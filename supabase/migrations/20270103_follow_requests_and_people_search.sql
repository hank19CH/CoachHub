-- ════════════════════════════════════════════════════════════════════
-- Follow requests and people search. Idempotent.
--
-- Private profiles are hidden from non-followers, so nobody could find one
-- to request, and the owner could not see a private requester's name. These
-- functions return only what Instagram-style search shows: name, username,
-- photo, role and whether the account is private.
--
-- Requires: 20270102_private_accounts_and_counts.sql
-- ════════════════════════════════════════════════════════════════════

begin;

-- 1. The account being followed can decline a request or remove a follower.
drop policy if exists "Accounts can remove followers" on public.follows;
create policy "Accounts can remove followers"
  on public.follows for delete
  using (following_id = auth.uid());

-- 2. Find people by name or username, private accounts included.
create or replace function public.search_people(search_text text, max_results int default 20)
returns table (
  id uuid, username text, display_name text, avatar_url text,
  user_type user_type, is_private boolean, follow_status follow_status
)
language sql stable security definer set search_path = public
as $$
  -- Escape LIKE wildcards so "%" or "_" can't list everyone.
  with q as (
    select trim(search_text) as raw,
           replace(replace(replace(trim(search_text), '\', '\\'), '%', '\%'), '_', '\_') as safe
  )
  select p.id, p.username, p.display_name, p.avatar_url, p.user_type,
         coalesce(p.is_private, false), f.status
    from q
    join profiles p on p.username ilike '%' || q.safe || '%' or p.display_name ilike '%' || q.safe || '%'
    left join follows f on f.follower_id = auth.uid() and f.following_id = p.id
   where auth.uid() is not null
     and length(q.raw) >= 2
     and p.id <> auth.uid()
   order by (p.username ilike q.safe || '%' or p.display_name ilike q.safe || '%') desc, p.display_name
   limit least(greatest(max_results, 1), 50);
$$;

-- 3. The same few fields for one account, so a private profile can show a Follow button.
create or replace function public.get_account_card(account_username text)
returns table (
  id uuid, username text, display_name text, avatar_url text,
  user_type user_type, is_private boolean
)
language sql stable security definer set search_path = public
as $$
  select p.id, p.username, p.display_name, p.avatar_url, p.user_type, coalesce(p.is_private, false)
    from profiles p
   where auth.uid() is not null and p.username = account_username;
$$;

-- 4. Requests waiting for the signed-in user, newest first.
create or replace function public.get_follow_requests()
returns table (
  follow_id uuid, requested_at timestamptz,
  id uuid, username text, display_name text, avatar_url text
)
language sql stable security definer set search_path = public
as $$
  select f.id, f.created_at, p.id, p.username, p.display_name, p.avatar_url
    from follows f
    join profiles p on p.id = f.follower_id
   where f.following_id = auth.uid() and f.status = 'pending'
   order by f.created_at desc;
$$;

revoke execute on function public.search_people(text, int) from public, anon;
revoke execute on function public.get_account_card(text) from public, anon;
revoke execute on function public.get_follow_requests() from public, anon;
grant execute on function public.search_people(text, int) to authenticated;
grant execute on function public.get_account_card(text) to authenticated;
grant execute on function public.get_follow_requests() to authenticated;

-- 5. Notify on a request and when it is accepted, not only on a direct follow.
create or replace function public.notify_new_follower()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  follower  profiles%rowtype;
  followed  profiles%rowtype;
begin
  select * into follower from profiles where id = new.follower_id;
  select * into followed from profiles where id = new.following_id;

  if tg_op = 'UPDATE' then
    if old.status = 'pending' and new.status = 'active' then
      perform create_notification(
        new.follower_id, new.following_id, 'follow', 'user', new.following_id,
        'Follow request accepted',
        followed.display_name || ' accepted your follow request',
        '/profile/' || followed.username);
    end if;
  elsif new.status = 'pending' then
    perform create_notification(
      new.following_id, new.follower_id, 'follow', 'user', new.follower_id,
      'Follow request',
      follower.display_name || ' asked to follow you',
      '/follow-requests');
  else
    perform create_notification(
      new.following_id, new.follower_id, 'follow', 'user', new.follower_id,
      'New follower',
      follower.display_name || ' started following you',
      '/profile/' || follower.username);
  end if;
  return new;
end $$;

drop trigger if exists on_new_follow on public.follows;
create trigger on_new_follow
  after insert or update of status on public.follows
  for each row execute function public.notify_new_follower();

-- 6. Turning a private account public accepts whoever is waiting.
create or replace function public.accept_requests_when_public()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  update follows set status = 'active' where following_id = new.id and status = 'pending';
  return new;
end $$;

drop trigger if exists trg_profiles_accept_requests on public.profiles;
create trigger trg_profiles_accept_requests
  after update of is_private on public.profiles
  for each row when (old.is_private and not coalesce(new.is_private, false))
  execute function public.accept_requests_when_public();

commit;
