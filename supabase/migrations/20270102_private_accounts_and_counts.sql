-- ════════════════════════════════════════════════════════════════════
-- Private accounts are enforced by the database, and likes/comments
-- count once. Idempotent.
--
-- Requires: 20261026_likes_count_trigger.sql, 20261030_comments_count_trigger.sql
-- ════════════════════════════════════════════════════════════════════

begin;

-- 1. The database decides whether a follow is a request or active.
--    Before this the follower chose the status, so anyone could follow a
--    private account without being accepted. The account being followed
--    could also rewrite who the follower was.
create or replace function public.guard_follow_write()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Service role and SQL editor (no signed-in user) pass through.
  if auth.uid() is null then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.status := case
      when exists (select 1 from public.profiles where id = new.following_id and is_private)
      then 'pending'::follow_status
      else 'active'::follow_status
    end;
  elsif (to_jsonb(new) - 'status') is distinct from (to_jsonb(old) - 'status') then
    raise exception 'Only the status of a follow can change' using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists trg_follows_guard_write on public.follows;
create trigger trg_follows_guard_write
  before insert or update on public.follows
  for each row execute function public.guard_follow_write();

-- 2. "Private Account: only followers can see your posts" now holds.
--    Before this, a private account's posts were visible to everyone unless
--    each one was also set to Followers.
--    Security definer: private profiles are hidden from the people this must refuse.
create or replace function public.can_see_post(post_author uuid, post_visibility visibility)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    post_author = auth.uid()
    or (post_visibility = 'public' and exists (
      select 1 from public.profiles
      where id = post_author and not coalesce(is_private, false)
    ))
    or (post_visibility in ('public', 'followers') and exists (
      select 1 from public.follows
      where follower_id = auth.uid() and following_id = post_author and status = 'active'
    )),
    false);
$$;

drop policy if exists "Public posts viewable by all" on public.posts;
drop policy if exists "Posts viewable by their audience" on public.posts;
create policy "Posts viewable by their audience"
  on public.posts for select
  using (public.can_see_post(author_id, visibility));

-- The workout behind a shared post follows the same rule. Policies always pass
-- auth.uid() as viewer_uuid; the argument stays so those policies keep working.
create or replace function public.completion_is_shared_in_post(completion_uuid uuid, viewer_uuid uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from posts p
    where p.workout_completion_id = completion_uuid
      and can_see_post(p.author_id, p.visibility)
  );
$$;

create or replace function public.assignment_is_shared_in_post(assignment_uuid uuid, viewer_uuid uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from workout_completions wc
    join posts p on p.workout_completion_id = wc.id
    where wc.assignment_id = assignment_uuid
      and can_see_post(p.author_id, p.visibility)
  );
$$;

create or replace function public.workout_is_shared_in_post(workout_uuid uuid, viewer_uuid uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from workout_assignments wa
    join workout_completions wc on wc.assignment_id = wa.id
    join posts p on p.workout_completion_id = wc.id
    where wa.workout_id = workout_uuid
      and can_see_post(p.author_id, p.visibility)
  );
$$;

-- 3. Remove the original count triggers, made in the dashboard. The trg_*
--    versions replaced them, but both ran, so liking or commenting on your
--    own post counted twice.
drop trigger if exists trigger_update_likes_count on public.likes;
drop trigger if exists trigger_update_comments_count on public.comments;

select set_config('coachhub.allow_count_write', 'on', true);
update public.posts p
   set likes_count = c.likes, comments_count = c.comments
  from (
    select id,
           (select count(*) from public.likes l where l.post_id = posts.id) as likes,
           (select count(*) from public.comments m where m.post_id = posts.id) as comments
      from public.posts
  ) c
 where c.id = p.id
   and (p.likes_count is distinct from c.likes or p.comments_count is distinct from c.comments);

commit;
