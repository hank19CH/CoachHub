-- ════════════════════════════════════════════════════════════════════
-- Report and block. Idempotent.
--
-- Block: each person stops seeing the other's profile, posts, comments, likes
-- and conversation, and neither can follow or message the other. Coaching data
-- (workouts, results, their notifications) is untouched: ending that is a
-- separate step. The blocked person is not told.
--
-- Report: saved to public.reports, which nobody can read through the app.
-- Review it in the Supabase dashboard (Table Editor > reports).
--
-- The rules are RESTRICTIVE policies: they narrow the existing policies
-- instead of replacing them.
--
-- Requires: 20270103_follow_requests_and_people_search.sql
-- ════════════════════════════════════════════════════════════════════

begin;

-- ── 1. Blocks ───────────────────────────────────────────────────────
create table if not exists public.blocks (
  blocker_id uuid not null references public.profiles(id) on delete cascade,
  blocked_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
create index if not exists idx_blocks_blocked on public.blocks (blocked_id);

alter table public.blocks enable row level security;
revoke all on public.blocks from anon, authenticated;
grant select, insert, delete on public.blocks to authenticated;

drop policy if exists "Users manage their own blocks" on public.blocks;
create policy "Users manage their own blocks"
  on public.blocks for all to authenticated
  using (blocker_id = auth.uid())
  with check (blocker_id = auth.uid());

-- True when either person has blocked the other. SECURITY DEFINER because the
-- blocked person cannot read the row.
create or replace function public.is_blocked_with(other_user uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from blocks
    where (blocker_id = auth.uid() and blocked_id = other_user)
       or (blocker_id = other_user and blocked_id = auth.uid())
  );
$$;

create or replace function public.is_coaching_with(other_user uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from coach_athletes
    where status = 'active'
      and ((coach_id = auth.uid() and athlete_id = other_user)
        or (coach_id = other_user and athlete_id = auth.uid()))
  );
$$;

-- Blocking ends follows both ways and clears social notifications between the two.
create or replace function public.apply_block()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  delete from follows
   where (follower_id = new.blocker_id and following_id = new.blocked_id)
      or (follower_id = new.blocked_id and following_id = new.blocker_id);
  delete from notifications
   where type in ('like', 'comment', 'follow', 'message')
     and ((user_id = new.blocker_id and actor_id = new.blocked_id)
       or (user_id = new.blocked_id and actor_id = new.blocker_id));
  return new;
end $$;

drop trigger if exists trg_blocks_apply on public.blocks;
create trigger trg_blocks_apply
  after insert on public.blocks
  for each row execute function public.apply_block();

-- ── 2. What a block hides ───────────────────────────────────────────
-- Same rule as 20270102, plus the block check.
create or replace function public.can_see_post(post_author uuid, post_visibility visibility)
returns boolean
language sql stable security definer set search_path = public
as $$
  select coalesce(
    post_author = auth.uid()
    or (not is_blocked_with(post_author) and (
      (post_visibility = 'public' and exists (
        select 1 from public.profiles
        where id = post_author and not coalesce(is_private, false)
      ))
      or (post_visibility in ('public', 'followers') and exists (
        select 1 from public.follows
        where follower_id = auth.uid() and following_id = post_author and status = 'active'
      ))
    )),
    false);
$$;

-- A coach and athlete still see each other's name in the coaching screens.
drop policy if exists "Blocked accounts are hidden" on public.profiles;
create policy "Blocked accounts are hidden"
  on public.profiles as restrictive for select
  using (not public.is_blocked_with(id) or public.is_coaching_with(id));

drop policy if exists "Comments from blocked accounts are hidden" on public.comments;
create policy "Comments from blocked accounts are hidden"
  on public.comments as restrictive for select
  using (not public.is_blocked_with(author_id));

drop policy if exists "Likes from blocked accounts are hidden" on public.likes;
create policy "Likes from blocked accounts are hidden"
  on public.likes as restrictive for select
  using (not public.is_blocked_with(user_id));

-- Hidden, not deleted: unblocking brings the conversation back. The policies on
-- messages look the conversation up, so its messages follow the same rule.
drop policy if exists "Conversations with blocked accounts are hidden" on public.conversations;
create policy "Conversations with blocked accounts are hidden"
  on public.conversations as restrictive for select
  using (not public.is_blocked_with(participant_1_id) and not public.is_blocked_with(participant_2_id));

-- ── 3. What a block stops ───────────────────────────────────────────
drop policy if exists "Blocked accounts cannot follow" on public.follows;
create policy "Blocked accounts cannot follow"
  on public.follows as restrictive for insert
  with check (not public.is_blocked_with(following_id));

drop policy if exists "Blocked accounts cannot start conversations" on public.conversations;
create policy "Blocked accounts cannot start conversations"
  on public.conversations as restrictive for insert
  with check (not public.is_blocked_with(participant_1_id) and not public.is_blocked_with(participant_2_id));

-- Until now anyone with a post's id could like or comment on it, even if they
-- could not see it. The lookup runs under the posts policy.
drop policy if exists "Comment only on posts you can see" on public.comments;
create policy "Comment only on posts you can see"
  on public.comments as restrictive for insert
  with check (exists (select 1 from public.posts where posts.id = comments.post_id));

drop policy if exists "Like only posts you can see" on public.likes;
create policy "Like only posts you can see"
  on public.likes as restrictive for insert
  with check (exists (select 1 from public.posts where posts.id = likes.post_id));

-- Clients insert some notifications directly, so the block is applied here.
-- Skipped silently. Coaching notifications between a coach and athlete still go through.
create or replace function public.skip_blocked_notifications()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  sender uuid := coalesce(auth.uid(), new.actor_id);
begin
  if exists (
       select 1 from blocks
       where (blocker_id = new.user_id and blocked_id in (sender, new.actor_id))
          or (blocked_id = new.user_id and blocker_id in (sender, new.actor_id))
     )
     and (new.type in ('like', 'comment', 'follow', 'message')
          or not exists (
            select 1 from coach_athletes
            where status = 'active'
              and ((coach_id = sender and athlete_id = new.user_id)
                or (coach_id = new.user_id and athlete_id = sender))
          ))
  then
    return null;
  end if;
  return new;
end $$;

drop trigger if exists trg_notifications_skip_blocked on public.notifications;
create trigger trg_notifications_skip_blocked
  before insert on public.notifications
  for each row execute function public.skip_blocked_notifications();

-- ── 4. Search and account lookups leave blocked accounts out ────────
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
     and not is_blocked_with(p.id)
   order by (p.username ilike q.safe || '%' or p.display_name ilike q.safe || '%') desc, p.display_name
   limit least(greatest(max_results, 1), 50);
$$;

create or replace function public.get_account_card(account_username text)
returns table (
  id uuid, username text, display_name text, avatar_url text,
  user_type user_type, is_private boolean
)
language sql stable security definer set search_path = public
as $$
  select p.id, p.username, p.display_name, p.avatar_url, p.user_type, coalesce(p.is_private, false)
    from profiles p
   where auth.uid() is not null and p.username = account_username
     and not is_blocked_with(p.id);
$$;

-- For Settings > Blocked accounts. Only the person who blocked sees the entry.
create or replace function public.get_blocked_accounts()
returns table (id uuid, username text, display_name text, avatar_url text, blocked_at timestamptz)
language sql stable security definer set search_path = public
as $$
  select p.id, p.username, p.display_name, p.avatar_url, b.created_at
    from blocks b
    join profiles p on p.id = b.blocked_id
   where b.blocker_id = auth.uid()
   order by b.created_at desc;
$$;

revoke execute on function public.get_blocked_accounts() from public, anon;
grant execute on function public.get_blocked_accounts() to authenticated;

-- ── 5. Reports ──────────────────────────────────────────────────────
create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  status text not null default 'open' check (status in ('open', 'actioned', 'dismissed')),
  target_type text not null check (target_type in ('post', 'comment', 'profile')),
  target_id uuid not null,  -- no foreign key: the report outlives deleted content
  reason text not null check (reason in
    ('spam', 'harassment', 'hate', 'nudity', 'violence', 'self_harm', 'impersonation', 'other')),
  details text check (length(details) <= 1000),
  -- What was reported, as it was at the time
  snapshot jsonb not null,
  reported_user_id uuid references public.profiles(id) on delete set null,
  reporter_id uuid references public.profiles(id) on delete set null
);
-- One open report per person per item
create unique index if not exists idx_reports_one_open
  on public.reports (reporter_id, target_type, target_id) where status = 'open';

alter table public.reports enable row level security;  -- no policies: no access through the API
revoke all on public.reports from anon, authenticated;

create or replace function public.submit_report(
  report_target_type text, report_target_id uuid, report_reason text, report_details text default null
)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  owner_id uuid;
  content  jsonb;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in';
  end if;

  if report_target_type = 'post' then
    select p.author_id,
           jsonb_build_object('text', p.content, 'posted_at', p.created_at, 'media',
             (select coalesce(jsonb_agg(m.url), '[]') from post_media m where m.post_id = p.id))
      into owner_id, content
      from posts p
     where p.id = report_target_id and can_see_post(p.author_id, p.visibility);
  elsif report_target_type = 'comment' then
    select c.author_id,
           jsonb_build_object('text', c.content, 'posted_at', c.created_at, 'post_id', c.post_id)
      into owner_id, content
      from comments c join posts p on p.id = c.post_id
     where c.id = report_target_id and can_see_post(p.author_id, p.visibility)
       and not is_blocked_with(c.author_id);
  elsif report_target_type = 'profile' then
    select p.id, jsonb_build_object('bio', p.bio, 'avatar_url', p.avatar_url)
      into owner_id, content
      from profiles p where p.id = report_target_id;
  end if;

  if owner_id is null then
    raise exception 'report_target_not_found';
  end if;
  if owner_id = auth.uid() then
    raise exception 'cannot_report_yourself';
  end if;
  if (select count(*) from reports
       where reporter_id = auth.uid() and created_at > now() - interval '1 day') >= 20 then
    raise exception 'rate_limited';
  end if;

  insert into reports (reporter_id, reported_user_id, target_type, target_id, reason, details, snapshot)
  select auth.uid(), owner_id, report_target_type, report_target_id, report_reason,
         nullif(trim(report_details), ''),
         content || jsonb_build_object('username', p.username, 'display_name', p.display_name)
    from profiles p where p.id = owner_id
  on conflict (reporter_id, target_type, target_id) where status = 'open' do nothing;
end $$;

revoke execute on function public.submit_report(text, uuid, text, text) from public, anon;
grant execute on function public.submit_report(text, uuid, text, text) to authenticated;

commit;
