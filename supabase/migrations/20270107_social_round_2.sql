-- ════════════════════════════════════════════════════════════════════
-- Social, round 2. Idempotent.
--   1. Workout cards are stored on the post, so sharing a session no longer opens the session itself
--   2. Post topics, editing, and ready-made posts
--   3. Replies to comments
--   4. Interests, For You order, suggested people, follow counts
--   5. Photos and videos are private files, opened only by people who can see the post or chat
--
-- Requires: 20270104 (blocks) and 20270105_leave_coach_and_delete_account.sql
-- ════════════════════════════════════════════════════════════════════

begin;

alter table public.posts add column if not exists workout_card jsonb;
alter table public.posts add column if not exists topic text check (length(topic) <= 40);
alter table public.posts add column if not exists edited_at timestamptz;
-- Which training moment a ready-made post came from, so it is offered once
alter table public.posts add column if not exists moment_key text check (length(moment_key) <= 200);

-- ── 1. Workout cards ────────────────────────────────────────────────
-- Until now, anyone who could see a shared workout post could read the whole session through the
-- API: coach's feedback, private notes, exercises the athlete left out. Now the post carries only
-- what the athlete chose to show.
create or replace function public.build_workout_card(completion uuid)
returns jsonb
language sql stable security definer set search_path = public
as $$
  with c as (
    select wc.*, w.name as workout_name,
           '{"show_duration":true,"show_rpe":true,"show_workout_name":true,"show_exercise_details":true,"highlight_pbs_only":false}'::jsonb
             || coalesce(wc.share_settings, '{}') as settings
      from workout_completions wc
      left join workout_assignments a on a.id = wc.assignment_id
      left join workouts w on w.id = a.workout_id
     where wc.id = completion
  ), shown as (
    select e.*, coalesce(r.is_pb, false) as is_pb
      from c
      join exercise_results r on r.completion_id = c.id
      join exercises e on e.id = r.exercise_id
     where (coalesce(cardinality(c.shared_exercise_ids), 0) = 0 or e.id = any (c.shared_exercise_ids))
       and (not (c.settings->>'highlight_pbs_only')::boolean or coalesce(r.is_pb, false))
  )
  select jsonb_build_object(
    'workoutName', case when (settings->>'show_workout_name')::boolean then coalesce(workout_name, 'Workout') else 'Workout' end,
    'duration', case when (settings->>'show_duration')::boolean then duration_minutes end,
    'overallRpe', case when (settings->>'show_rpe')::boolean then overall_rpe end,
    'completedAt', completed_at,
    'shareSettings', settings,
    'pbCount', (select count(*) from shown where is_pb),
    'exercises', case when (settings->>'show_exercise_details')::boolean then
      (select coalesce(jsonb_agg(jsonb_build_object(
          'name', name, 'sets', sets, 'reps', reps, 'weight', weight_kg,
          'duration', duration_seconds, 'distance', distance_meters, 'isPb', is_pb) order by order_index), '[]')
         from shown)
      else '[]'::jsonb end
  ) from c;
$$;
revoke execute on function public.build_workout_card(uuid) from public, anon, authenticated;

-- The post now stands on its own if the session is deleted
alter table public.posts drop constraint if exists posts_workout_completion_id_fkey;
alter table public.posts add constraint posts_workout_completion_id_fkey
  foreign key (workout_completion_id) references public.workout_completions(id) on delete set null;

drop trigger if exists trg_posts_guard_content on public.posts;
update public.posts set workout_card = build_workout_card(workout_completion_id)
 where workout_completion_id is not null and workout_card is null;

-- The database writes the card and the edited time; the app can't.
create or replace function public.guard_post_content()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    new.edited_at := null;
    new.workout_card := null;
    if new.workout_completion_id is not null then
      if not exists (select 1 from workout_completions
                      where id = new.workout_completion_id and athlete_id = new.author_id) then
        raise exception 'not_your_workout';
      end if;
      new.workout_card := build_workout_card(new.workout_completion_id);
    end if;
  else
    new.workout_card := old.workout_card;
    -- The link may only be cleared, which happens when the session is deleted
    if new.workout_completion_id is not null then
      new.workout_completion_id := old.workout_completion_id;
    end if;
    new.edited_at := case when new.content is distinct from old.content then now() else old.edited_at end;
  end if;
  return new;
end $$;

create trigger trg_posts_guard_content
  before insert or update on public.posts
  for each row execute function public.guard_post_content();

drop policy if exists "Feed: view completions linked to visible posts" on public.workout_completions;
drop policy if exists "Feed: view exercise results linked to visible posts" on public.exercise_results;
drop policy if exists "Feed: view exercises linked to visible posts" on public.exercises;
drop policy if exists "Feed: view workouts linked to visible posts" on public.workouts;
drop policy if exists "Feed: view assignments linked to visible posts" on public.workout_assignments;

-- As in 20270105, without the exception for shared sessions
drop policy if exists "Former coaches lose access" on public.workout_completions;
create policy "Former coaches lose access" on public.workout_completions as restrictive for all to authenticated
  using (athlete_id = (select auth.uid()) or not coach_link_ended((select auth.uid()), athlete_id));

drop function if exists public.completion_is_shared_in_post(uuid, uuid);
drop function if exists public.assignment_is_shared_in_post(uuid, uuid);
drop function if exists public.workout_is_shared_in_post(uuid, uuid);

-- ── 2. Ready-made posts ─────────────────────────────────────────────
-- Things from the last 14 days the signed-in athlete might want to share. Nothing is posted here:
-- the app shows them, and the athlete edits and publishes, or not.
create or replace function public.get_share_moments()
returns table (key text, kind text, name text, pb_type text, value numeric, happened_at timestamptz)
language sql stable security definer set search_path = public
as $$
  with moments as (
    -- A best that beat an earlier one
    select 'pb:' || b.id || ':' || b.value as key, 'pb' as kind, b.exercise_name as name,
           b.pb_type::text as pb_type, b.value, b.achieved_at as happened_at
      from personal_bests b
      join exercise_results r on r.id = b.exercise_result_id and r.is_pb
     where b.athlete_id = auth.uid() and b.source = 'logged'
    union all
    -- 10, 25, 50, 100, then every 100 sessions
    select 'sessions:' || n, 'sessions', null, null, n, completed_at
      from (select completed_at, row_number() over (order by completed_at, id) as n
              from workout_completions where athlete_id = auth.uid()) s
     where n in (10, 25, 50) or n % 100 = 0
    union all
    -- Every session of a whole training block done
    select 'block:' || t.id, 'block', t.name, null, count(*), max(c.last_done)
      from training_blocks t
      join block_weeks bw on bw.training_block_id = t.id
      join workout_assignments a on a.block_week_id = bw.id and a.athlete_id = auth.uid()
      left join lateral (select max(completed_at) as last_done from workout_completions
                          where assignment_id = a.id) c on true
     group by t.id
    having bool_and(c.last_done is not null)
       and count(distinct bw.id) = (select count(*) from block_weeks where training_block_id = t.id)
  )
  select m.* from moments m
   where m.happened_at > now() - interval '14 days'
     and not exists (select 1 from posts p where p.author_id = auth.uid() and p.moment_key = m.key)
   order by m.happened_at desc
   limit 5;
$$;

-- ── 3. Replies ──────────────────────────────────────────────────────
-- A function, because a policy on comments can't look at comments itself.
create or replace function public.can_reply_to(parent uuid, post uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from comments
                  where id = parent and post_id = post and not is_blocked_with(author_id));
$$;

drop policy if exists "Reply only to comments you can see" on public.comments;
create policy "Reply only to comments you can see"
  on public.comments as restrictive for insert
  with check (parent_id is null or public.can_reply_to(parent_id, post_id));

-- A comment's text can change, but it can't be moved to another post or person.
revoke update on public.comments from anon, authenticated;
grant update (content, updated_at) on public.comments to authenticated;

create or replace function public.notify_post_comment()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  post_author   uuid := (select author_id from posts where id = new.post_id);
  parent_author uuid := (select author_id from comments where id = new.parent_id);
  commenter     text := (select display_name from profiles where id = new.author_id);
begin
  if parent_author is not null then
    perform create_notification(
      parent_author, new.author_id, 'comment', 'post', new.post_id,
      'New reply', commenter || ' replied to your comment', '/post/' || new.post_id);
  end if;
  if post_author is distinct from parent_author then
    perform create_notification(
      post_author, new.author_id, 'comment', 'post', new.post_id,
      'New comment on your post', commenter || ' commented on your post', '/post/' || new.post_id);
  end if;
  return new;
end $$;

-- ── 4. Interests and finding people ─────────────────────────────────
-- Private to the person. The list of topics lives in the app (src/config/topics.ts).
create table if not exists public.user_interests (
  user_id uuid not null references public.profiles(id) on delete cascade,
  topic text not null check (length(topic) between 1 and 40),
  primary key (user_id, topic)
);
alter table public.user_interests enable row level security;
revoke all on public.user_interests from anon, authenticated;
grant select, insert, delete on public.user_interests to authenticated;
drop policy if exists "Users manage their own interests" on public.user_interests;
create policy "Users manage their own interests"
  on public.user_interests for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create index if not exists idx_posts_public_recent on public.posts (created_at desc) where visibility = 'public';

-- Order for the For You feed and Explore. A post is ranked by when it was made, moved forward by
-- 12 hours if you follow the author, 24 if it is about one of your interests, and up to 24 for
-- likes and comments. Runs as the caller, so the posts policy decides what can appear.
create or replace function public.rank_posts(page_size int default 20, skip int default 0, only_new_people boolean default false)
returns table (id uuid)
language sql stable set search_path = public
as $$
  with mine as (
    select following_id from follows where follower_id = auth.uid() and status = 'active'
  ), recent as (
    select p.* from posts p
     where p.visibility = 'public'
       and (not only_new_people
            or (p.author_id <> auth.uid() and p.author_id not in (select following_id from mine)))
     order by p.created_at desc
     limit 500
  )
  select r.id from recent r
   order by extract(epoch from r.created_at) / 3600
            + case when r.author_id in (select following_id from mine) then 12 else 0 end
            + case when r.topic in (select topic from user_interests where user_id = auth.uid()) then 24 else 0 end
            + least(24, 5 * ln(1 + r.likes_count + 2 * r.comments_count)) desc, r.id
   limit least(greatest(page_size, 1), 50) offset greatest(skip, 0);
$$;

-- Public accounts to follow, with the reason shown. Uses only what is already public (sport, posts),
-- plus how many people you follow also follow them.
create or replace function public.get_suggested_people(max_results int default 10)
returns table (
  id uuid, username text, display_name text, avatar_url text, user_type user_type,
  mutual_count int, shared_sport text, shared_topic text
)
language sql stable security definer set search_path = public
as $$
  with me as (select p.id, p.sport_ids from profiles p where p.id = auth.uid()),
  mine as (select following_id from follows where follower_id = auth.uid()),
  candidates as (
    select p.*,
      (select count(*)::int from follows f where f.following_id = p.id and f.status = 'active'
          and f.follower_id in (select f2.following_id from follows f2 where f2.follower_id = auth.uid() and f2.status = 'active')) as mutual,
      (select s.name from sports s, me where s.id = any (p.sport_ids) and s.id = any (me.sport_ids) limit 1) as sport,
      (select o.topic from posts o where o.author_id = p.id and o.visibility = 'public'
          and o.topic in (select topic from user_interests where user_id = auth.uid())
        group by o.topic order by count(*) desc limit 1) as topic,
      (select count(*) from follows f where f.following_id = p.id and f.status = 'active') as followers,
      (select max(o.created_at) from posts o where o.author_id = p.id and o.visibility = 'public') as last_post
    from profiles p, me
   where p.id <> me.id
     and not coalesce(p.is_private, false)
     and p.id not in (select following_id from mine)
     and not is_blocked_with(p.id)
  )
  select c.id, c.username, c.display_name, c.avatar_url, c.user_type, c.mutual, c.sport, c.topic
    from candidates c
   order by least(c.mutual, 5) * 2
            + case when c.sport is not null then 3 else 0 end
            + case when c.topic is not null then 3 else 0 end
            + case when c.last_post > now() - interval '30 days' then 2 else 0 end
            + ln(1 + c.followers) desc, c.created_at desc
   limit least(greatest(max_results, 1), 30);
$$;

-- People can only read their own follows, so other profiles' totals came out wrong.
create or replace function public.get_follow_counts(account uuid)
returns table (followers bigint, following bigint)
language sql stable security definer set search_path = public
as $$
  select (select count(*) from follows where following_id = account and status = 'active'),
         (select count(*) from follows where follower_id = account and status = 'active')
   where not is_blocked_with(account);
$$;

revoke execute on function public.get_share_moments() from public, anon;
revoke execute on function public.rank_posts(int, int, boolean) from public, anon;
revoke execute on function public.get_suggested_people(int) from public, anon;
grant execute on function public.get_share_moments() to authenticated;
grant execute on function public.rank_posts(int, int, boolean) to authenticated;
grant execute on function public.get_suggested_people(int) to authenticated;
grant execute on function public.get_follow_counts(uuid) to anon, authenticated;

-- ── 5. Private files ────────────────────────────────────────────────
-- post_media.url and messages.attachment_url keep the full address; the app swaps it for a signed
-- link that expires. Files sit in <author id>/… and <conversation id>/….
create index if not exists idx_post_media_path on public.post_media (split_part(url, '/post-media/', 2));

create or replace function public.can_see_post_file(path text)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from post_media m join posts p on p.id = m.post_id
     where split_part(m.url, '/post-media/', 2) = path
       -- Without this, linking someone else's file from your own post would open it
       and split_part(path, '/', 1) = p.author_id::text
       and can_see_post(p.author_id, p.visibility)
  );
$$;

update storage.buckets set public = false where id in ('post-media', 'message-attachments');

drop policy if exists "Public post media viewable by anyone" on storage.objects;
drop policy if exists "Post files follow the post" on storage.objects;
create policy "Post files follow the post" on storage.objects for select
  using (bucket_id = 'post-media'
         and ((storage.foldername(name))[1] = auth.uid()::text or public.can_see_post_file(name)));

-- The lookup runs under the conversations policy: the two people in it, unless one blocked the other.
drop policy if exists "Anyone can view message attachments" on storage.objects;
drop policy if exists "Chat files follow the conversation" on storage.objects;
create policy "Chat files follow the conversation" on storage.objects for select to authenticated
  using (bucket_id = 'message-attachments'
         and (owner_id = auth.uid()::text
              or exists (select 1 from public.conversations c where c.id::text = (storage.foldername(name))[1])));

drop policy if exists "Users can upload message attachments" on storage.objects;
create policy "Users can upload message attachments" on storage.objects for insert to authenticated
  with check (bucket_id = 'message-attachments'
              and exists (select 1 from public.conversations c where c.id::text = (storage.foldername(name))[1]));

commit;
