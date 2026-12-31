-- ════════════════════════════════════════════════════════════════════
-- Admin portal (/admin): review reports, look after accounts, see sales and errors. Idempotent.
--
-- Who is an admin: a row in public.app_admins (added by hand, 20270106). Nobody can become one
-- through the app.
--
-- The app only reaches this through the admin_* functions, and each one starts with require_admin().
-- They leave out messages, training results, check-ins and applications on purpose: running the
-- platform doesn't need them.
--
-- Removing a post or comment hides it, so a mistake can be undone. Suspending an account signs the
-- person out, stops them signing in, and hides them the way a block does (is_blocked_with).
--
-- Requires: 20270108_storefront_round_3.sql
-- ════════════════════════════════════════════════════════════════════

begin;

-- ─── 1. Who is an admin ─────────────────────────────────────────────
create or replace function public.is_app_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from app_admins where user_id = auth.uid());
$$;

create or replace function public.require_admin()
returns uuid language plpgsql stable security definer set search_path = public as $$
begin
  if not is_app_admin() then
    raise exception 'NOT_ADMIN' using errcode = '42501';
  end if;
  return auth.uid();
end $$;

-- ─── 2. Tables. No policies: only the functions below reach them ────
create table if not exists public.account_suspensions (
  user_id    uuid primary key references public.profiles(id) on delete cascade,
  reason     text not null check (char_length(reason) between 1 and 500),
  created_at timestamptz not null default now()
);
create table if not exists public.admin_actions (
  id         uuid primary key default gen_random_uuid(),
  admin_id   uuid references public.profiles(id) on delete set null,
  action     text not null,
  -- The account it was about. The name is kept as it was, in case the account goes.
  user_id    uuid references public.profiles(id) on delete set null,
  username   text,
  details    text,
  created_at timestamptz not null default now()
);
create index if not exists admin_actions_recent_idx on public.admin_actions (created_at desc);
create index if not exists admin_actions_user_idx on public.admin_actions (user_id, created_at desc);
alter table public.account_suspensions enable row level security;
alter table public.admin_actions       enable row level security;
revoke all on public.account_suspensions, public.admin_actions, public.app_admins, public.app_errors from anon, authenticated;

alter table public.reports
  add column if not exists outcome text check (outcome in ('kept', 'removed', 'suspended')),
  add column if not exists reviewed_at timestamptz;
create index if not exists idx_reports_target on public.reports (target_type, target_id);

alter table public.posts    add column if not exists removed_at timestamptz;
alter table public.comments add column if not exists removed_at timestamptz;

-- ─── 3. Removed content is hidden from everyone, its author included ─
drop policy if exists "Removed posts are hidden" on public.posts;
create policy "Removed posts are hidden" on public.posts as restrictive for select using (removed_at is null);
-- An update without a filter is not checked against the select rule, so say it here too
drop policy if exists "Removed posts cannot be changed" on public.posts;
create policy "Removed posts cannot be changed" on public.posts as restrictive for update using (removed_at is null);
drop policy if exists "Removed comments are hidden" on public.comments;
create policy "Removed comments are hidden" on public.comments as restrictive for select using (removed_at is null);
drop policy if exists "Removed comments cannot be changed" on public.comments;
create policy "Removed comments cannot be changed" on public.comments as restrictive for update using (removed_at is null);

-- These run past the rules above, so they check for themselves (otherwise as in 20270107)
create or replace function public.can_see_post_file(path text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from post_media m join posts p on p.id = m.post_id
     where split_part(m.url, '/post-media/', 2) = path
       -- Without this, linking someone else's file from your own post would open it
       and split_part(path, '/', 1) = p.author_id::text
       and p.removed_at is null
       and can_see_post(p.author_id, p.visibility)
  );
$$;
create or replace function public.can_reply_to(parent uuid, post uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from comments
                  where id = parent and post_id = post and removed_at is null and not is_blocked_with(author_id));
$$;

-- An admin can open the photos and videos of a reported post, and no others.
create or replace function public.can_review_file(path text)
returns boolean language sql stable security definer set search_path = public as $$
  select is_app_admin() and exists (
    select 1 from reports r cross join lateral jsonb_array_elements_text(r.snapshot -> 'media') as m(url)
     where r.target_type = 'post' and split_part(m.url, '/post-media/', 2) = path
       and split_part(path, '/', 1) = r.reported_user_id::text);
$$;
drop policy if exists "Admins can open reported files" on storage.objects;
create policy "Admins can open reported files" on storage.objects for select to authenticated
  using (bucket_id = 'post-media' and public.can_review_file(name));

-- ─── 4. Suspended accounts ──────────────────────────────────────────
-- Search, suggestions, coach pages, posts, comments and chats all ask this function, so a suspended
-- account disappears from all of them. Coaches and athletes still see who they train with.
create or replace function public.is_blocked_with(other_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from blocks
    where (blocker_id = auth.uid() and blocked_id = other_user)
       or (blocker_id = other_user and blocked_id = auth.uid())
  ) or exists (
    select 1 from account_suspensions where user_id = other_user and user_id is distinct from auth.uid()
  );
$$;

-- Signing out leaves the current access token working for up to an hour. These stop it being used to post.
create or replace function public.i_am_suspended()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from account_suspensions where user_id = auth.uid());
$$;
do $$
declare
  t text;
begin
  foreach t in array array['posts', 'comments', 'likes', 'follows', 'conversations', 'messages', 'notifications'] loop
    execute format('drop policy if exists "Suspended accounts cannot add" on public.%I', t);
    execute format('create policy "Suspended accounts cannot add" on public.%I as restrictive for insert to authenticated with check (not (select public.i_am_suspended()))', t);
  end loop;
  foreach t in array array['posts', 'comments', 'profiles'] loop
    execute format('drop policy if exists "Suspended accounts cannot edit" on public.%I', t);
    execute format('create policy "Suspended accounts cannot edit" on public.%I as restrictive for update to authenticated using (not (select public.i_am_suspended()))', t);
  end loop;
end $$;

-- Checkout runs as the server, past the rules above, so nobody new can pay a suspended coach.
create or replace function public.guard_suspended_sale()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from account_suspensions where user_id in (new.coach_id, new.buyer_id)) then
    raise exception 'ACCOUNT_SUSPENDED';
  end if;
  return new;
end $$;
drop trigger if exists guard_suspended_sale on public.store_orders;
create trigger guard_suspended_sale before insert on public.store_orders
  for each row execute function public.guard_suspended_sale();

-- ─── 5. Notices from CoachHub ───────────────────────────────────────
-- People can write some notifications directly. They must not be able to write one that looks like
-- it came from CoachHub, either in the table or through the helper the triggers use.
drop policy if exists "Only CoachHub sends its own notices" on public.notifications;
create policy "Only CoachHub sends its own notices" on public.notifications as restrictive for insert to anon, authenticated
  with check (type not in ('moderation', 'new_report', 'app_error'));
revoke execute on function public.create_notification(uuid, uuid, text, text, uuid, text, text, text) from public, anon, authenticated;

-- Blocking an admin must not stop these
drop trigger if exists trg_notifications_skip_blocked on public.notifications;
create trigger trg_notifications_skip_blocked before insert on public.notifications
  for each row when (new.type not in ('moderation', 'new_report', 'app_error'))
  execute function public.skip_blocked_notifications();

-- Tell admins about a report, once per reported thing until it has been reviewed.
create or replace function public.notify_new_report()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from reports where target_type = new.target_type and target_id = new.target_id
                    and status = 'open' and id <> new.id) then
    insert into notifications (user_id, type, title, message, action_url)
    select user_id, 'new_report', 'New report to review',
           'A ' || new.target_type || ' by @' || coalesce(new.snapshot ->> 'username', 'someone') || ' was reported.', '/admin/reports'
      from app_admins;
  end if;
  return new;
end $$;
drop trigger if exists trg_reports_notify on public.reports;
create trigger trg_reports_notify after insert on public.reports
  for each row execute function public.notify_new_report();

-- As in 20270106, now with somewhere to go
create or replace function public.report_app_error(p_message text, p_place text, p_path text)
returns void language plpgsql security definer set search_path = public as $$
declare
  is_new boolean;
begin
  if coalesce(p_message, '') = '' then return; end if;
  -- Anyone can call this, so a flood stops at 100 new kinds an hour
  if (select count(*) from app_errors where first_seen > now() - interval '1 hour') >= 100 then return; end if;

  insert into app_errors (message, place, path)
  values (left(p_message, 300), left(coalesce(p_place, ''), 200), left(coalesce(p_path, ''), 200))
  on conflict (message, place) do update
     set times = app_errors.times + 1, last_seen = now(), path = excluded.path
  returning times = 1 into is_new;

  if is_new then
    insert into notifications (user_id, type, title, message, action_url)
    select user_id, 'app_error', 'New error in the app',
           left(concat_ws(' ', nullif(p_place, ''), p_message, 'on', p_path), 300), '/admin/errors'
      from app_admins;
  end if;
end $$;

-- ─── 6. What the portal does ────────────────────────────────────────
create or replace function public.log_admin_action(p_action text, p_user_id uuid, p_details text)
returns void language sql security definer set search_path = public as $$
  insert into admin_actions (admin_id, action, user_id, username, details)
  values (auth.uid(), p_action, p_user_id, (select username from profiles where id = p_user_id), p_details);
$$;

create or replace function public.set_content_removed(p_type text, p_id uuid, p_removed boolean)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  v_post uuid;
begin
  if p_type = 'post' then
    update posts set removed_at = case when p_removed then now() end
     where id = p_id and (removed_at is null) = p_removed;
    return found;
  end if;
  update comments set removed_at = case when p_removed then now() end
   where id = p_id and (removed_at is null) = p_removed returning post_id into v_post;
  if not found then return false; end if;
  -- The post's comment count only follows inserts and deletes (guard_post_counters)
  perform set_config('coachhub.allow_count_write', 'on', true);
  update posts set comments_count = greatest(coalesce(comments_count, 0) + case when p_removed then -1 else 1 end, 0) where id = v_post;
  perform set_config('coachhub.allow_count_write', 'off', true);
  return true;
end $$;

create or replace function public.admin_suspend(p_user_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform require_admin();
  if exists (select 1 from app_admins where user_id = p_user_id) then raise exception 'IS_ADMIN'; end if;
  insert into account_suspensions (user_id, reason) values (p_user_id, trim(p_reason)) on conflict (user_id) do nothing;
  if not found then return; end if;
  -- What Supabase's own "ban user" sets, then sign them out everywhere
  update auth.users set banned_until = now() + interval '100 years' where id = p_user_id;
  delete from auth.sessions where user_id = p_user_id;
  perform log_admin_action('suspended', p_user_id, trim(p_reason));
end $$;

create or replace function public.admin_unsuspend(p_user_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform require_admin();
  delete from account_suspensions where user_id = p_user_id;
  if not found then return; end if;
  update auth.users set banned_until = null where id = p_user_id;
  perform log_admin_action('unsuspended', p_user_id, null);
end $$;

-- Answers every open report about one post, comment or profile, and tells the people involved.
create or replace function public.admin_resolve_report(p_target_type text, p_target_id uuid, p_outcome text, p_reason text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  owner_id uuid;
  removed  boolean := false;
begin
  perform require_admin();
  if p_outcome not in ('kept', 'removed', 'suspended') or (p_outcome = 'removed' and p_target_type = 'profile') then
    raise exception 'BAD_OUTCOME';
  end if;
  perform 1 from reports where target_type = p_target_type and target_id = p_target_id and status = 'open' for update;
  if not found then raise exception 'ALREADY_REVIEWED'; end if;
  select reported_user_id into owner_id from reports
   where target_type = p_target_type and target_id = p_target_id and status = 'open' and reported_user_id is not null limit 1;

  if p_outcome <> 'kept' and p_target_type <> 'profile' then
    removed := set_content_removed(p_target_type, p_target_id, true);
  end if;
  if p_outcome = 'suspended' then
    if owner_id is null then raise exception 'ACCOUNT_GONE'; end if;
    perform admin_suspend(owner_id, p_reason);
  elsif removed then
    insert into notifications (user_id, type, title, message)
    values (owner_id, 'moderation', 'We removed your ' || p_target_type,
            'It was reported, and after a review we took it down for breaking the rules in our Terms.');
  end if;

  insert into notifications (user_id, type, title, message)
  select distinct reporter_id, 'moderation', 'Thanks for your report',
         case when p_outcome = 'kept' then 'We looked at it and it doesn''t break our rules, so it stays up. You can still block the person.'
              else 'We looked at it and took action.' end
    from reports where target_type = p_target_type and target_id = p_target_id and status = 'open' and reporter_id is not null;

  update reports set status = case when p_outcome = 'kept' then 'dismissed' else 'actioned' end, outcome = p_outcome, reviewed_at = now()
   where target_type = p_target_type and target_id = p_target_id and status = 'open';
  if p_outcome <> 'suspended' then -- admin_suspend writes its own line
    perform log_admin_action(case when p_outcome = 'kept' then 'kept_' else 'removed_' end || p_target_type, owner_id, null);
  end if;
end $$;

create or replace function public.admin_restore_content(p_target_type text, p_target_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  owner_id uuid;
begin
  perform require_admin();
  if not set_content_removed(p_target_type, p_target_id, false) then raise exception 'NOT_REMOVED'; end if;
  owner_id := case when p_target_type = 'post' then (select author_id from posts where id = p_target_id)
                   else (select author_id from comments where id = p_target_id) end;
  insert into notifications (user_id, type, title, message)
  values (owner_id, 'moderation', 'Your ' || p_target_type || ' is back up', 'We looked at it again and put it back.');
  perform log_admin_action('restored_' || p_target_type, owner_id, null);
end $$;

-- One entry per reported thing. Open ones: safety first, then oldest first. Reviewed ones: latest first.
create or replace function public.admin_reports(p_open boolean, p_limit integer default 20, p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform require_admin();
  return (
    with picked as (
      select r.target_type, r.target_id, count(*) as times, min(r.created_at) as first_at, max(r.reviewed_at) as reviewed_at,
             bool_or(r.reason in ('self_harm', 'violence')) as urgent,
             (array_agg(r.snapshot order by r.created_at desc))[1] as snapshot,
             (array_agg(r.outcome order by r.reviewed_at desc))[1] as outcome,
             (array_agg(r.reported_user_id order by r.created_at desc) filter (where r.reported_user_id is not null))[1] as owner_id,
             jsonb_agg(jsonb_build_object('reason', r.reason, 'details', r.details, 'created_at', r.created_at,
                                          'reporter', (select username from profiles where id = r.reporter_id)) order by r.created_at) as reports
        from reports r where (r.status = 'open') = p_open
       group by r.target_type, r.target_id
    ), page as (
      select *, count(*) over () as total from picked
       order by case when p_open then not urgent end, case when p_open then first_at end, reviewed_at desc, target_id
       limit least(greatest(p_limit, 1), 50) offset greatest(p_offset, 0)
    )
    select jsonb_build_object('total', coalesce(max(g.total), 0), 'items', coalesce(jsonb_agg(jsonb_build_object(
             'target_type', g.target_type, 'target_id', g.target_id, 'times', g.times, 'first_at', g.first_at, 'reviewed_at', g.reviewed_at,
             'urgent', g.urgent, 'outcome', g.outcome, 'snapshot', g.snapshot, 'reports', g.reports,
             'owner', case when o.id is not null then jsonb_build_object(
               'id', o.id, 'username', o.username, 'display_name', o.display_name, 'avatar_url', o.avatar_url,
               'suspended', exists (select 1 from account_suspensions s where s.user_id = o.id),
               'is_admin', exists (select 1 from app_admins a where a.user_id = o.id),
               'removed_before', (select count(distinct (x.target_type, x.target_id)) from reports x
                                   where x.reported_user_id = o.id and x.outcome in ('removed', 'suspended')
                                     and (x.target_type, x.target_id) <> (g.target_type, g.target_id))) end,
             -- 'up', 'removed' by us, or 'gone' because its author deleted it
             'state', case g.target_type
               when 'post' then coalesce((select case when p.removed_at is null then 'up' else 'removed' end from posts p where p.id = g.target_id), 'gone')
               when 'comment' then coalesce((select case when c.removed_at is null then 'up' else 'removed' end from comments c where c.id = g.target_id), 'gone')
               else case when o.id is null then 'gone' else 'up' end end,
             'text_now', case g.target_type
               when 'post' then (select content from posts p where p.id = g.target_id)
               when 'comment' then (select content from comments c where c.id = g.target_id)
               else o.bio end
           ) order by case when p_open then not g.urgent end, case when p_open then g.first_at end, g.reviewed_at desc, g.target_id), '[]'))
      from page g left join profiles o on o.id = g.owner_id);
end $$;

create or replace function public.admin_overview()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  week timestamptz := now() - interval '7 days';
begin
  perform require_admin();
  return jsonb_build_object(
    'open_reports', (select count(distinct (target_type, target_id)) from reports where status = 'open'),
    'errors', (select count(*) from app_errors),
    'suspended', (select count(*) from account_suspensions),
    'coaches', (select count(*) from profiles where user_type = 'coach'),
    'athletes', (select count(*) from profiles where user_type = 'athlete'),
    'followers', (select count(*) from profiles where user_type = 'follower'),
    'joined', (select count(*) from profiles where created_at > week),
    'unfinished', (select count(*) from profiles where user_type <> 'follower' and onboarding_completed_at is null),
    'coaches_with_athletes', (select count(distinct coach_id) from coach_athletes where status = 'active'),
    'took_part', (select count(*) from (
        select author_id from posts where created_at > week
        union select author_id from comments where created_at > week
        union select user_id from likes where created_at > week
        union select sender_id from messages where created_at > week
        union select athlete_id from workout_completions where completed_at > week) x),
    'posts', (select count(*) from posts where created_at > week and removed_at is null),
    'sessions_done', (select count(*) from workout_completions where completed_at > week),
    'ai_cost_usd', (select coalesce(sum(cost_usd), 0) from ai_imports where created_at >= date_trunc('month', now())),
    'recent', (select coalesce(jsonb_agg(to_jsonb(a) order by a.created_at desc), '[]') from (
        select x.id, x.action, x.user_id, x.username, x.details, x.created_at, p.display_name as admin
          from admin_actions x left join profiles p on p.id = x.admin_id order by x.created_at desc limit 10) a));
end $$;

create or replace function public.admin_people(p_search text default '', p_filter text default 'all', p_limit integer default 30, p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  pat text := '%' || replace(replace(replace(trim(coalesce(p_search, '')), '\', '\\'), '%', '\%'), '_', '\_') || '%';
begin
  perform require_admin();
  return (
    with page as (
      select p.id, p.username, p.display_name, p.avatar_url, p.user_type, p.created_at, u.email::text as email, u.last_sign_in_at,
             s.user_id is not null as suspended, count(*) over () as total
        from profiles p join auth.users u on u.id = p.id left join account_suspensions s on s.user_id = p.id
       where (p.username ilike pat or p.display_name ilike pat or u.email ilike pat)
         and case p_filter when 'all' then true when 'suspended' then s.user_id is not null else p.user_type::text = p_filter end
       order by p.created_at desc, p.id
       limit least(greatest(p_limit, 1), 100) offset greatest(p_offset, 0)
    )
    select jsonb_build_object('total', coalesce(max(total), 0),
                              'items', coalesce(jsonb_agg(to_jsonb(page) - 'total' order by created_at desc, id), '[]')) from page);
end $$;

create or replace function public.admin_person(p_user_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform require_admin();
  return (
    select jsonb_build_object(
      'id', p.id, 'username', p.username, 'display_name', p.display_name, 'avatar_url', p.avatar_url, 'bio', p.bio,
      'user_type', p.user_type, 'is_private', coalesce(p.is_private, false), 'created_at', p.created_at,
      'onboarded', p.user_type = 'follower' or p.onboarding_completed_at is not null,
      'email', u.email, 'last_sign_in_at', u.last_sign_in_at,
      'is_admin', exists (select 1 from app_admins a where a.user_id = p.id),
      'suspension', (select jsonb_build_object('reason', s.reason, 'created_at', s.created_at) from account_suspensions s where s.user_id = p.id),
      'posts', (select count(*) from posts where author_id = p.id and removed_at is null),
      'sessions_done', (select count(*) from workout_completions where athlete_id = p.id),
      'times_reported', (select count(distinct (target_type, target_id)) from reports where reported_user_id = p.id),
      -- Suspending doesn't stop Stripe, so the portal warns about these
      'pays_for', (select count(*) from store_orders where buyer_id = p.id and status in ('active', 'past_due')
                     and stripe_subscription_id is not null and not cancel_at_period_end),
      'paid_by', (select count(*) from store_orders where coach_id = p.id and status in ('active', 'past_due')
                    and stripe_subscription_id is not null and not cancel_at_period_end),
      'coach', (select jsonb_build_object(
          'tier', c.subscription_tier, 'status', c.subscription_status,
          'pays_coachhub', c.stripe_subscription_id is not null and c.subscription_status in ('trialing', 'active', 'past_due', 'paused'),
          'athletes', (select count(*) from coach_athletes where coach_id = p.id and status = 'active'),
          'seats', case when c.subscription_tier = 'team' then null else c.athlete_limit + c.bonus_seats_granted end,
          'offers', (select count(*) from store_products where coach_id = p.id and is_published),
          'can_take_payments', coach_store_open(p.id))
        from coach_profiles c where c.id = p.id),
      'history', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'action', a.action, 'details', a.details, 'created_at', a.created_at) order by a.created_at desc), '[]')
                    from (select * from admin_actions where user_id = p.id order by created_at desc limit 20) a))
      from profiles p join auth.users u on u.id = p.id where p.id = p_user_id);
end $$;

-- Give a coach a CoachHub plan without paying, or take it back. Seats match the Stripe webhook's.
create or replace function public.admin_set_free_plan(p_coach_id uuid, p_tier text)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform require_admin();
  if p_tier not in ('free', 'coach', 'team') then raise exception 'BAD_TIER'; end if;
  perform set_config('coachhub.allow_plan_write', 'on', true);
  update coach_profiles
     set subscription_tier = p_tier, subscription_status = case when p_tier = 'free' then 'inactive' else 'active' end,
         athlete_limit = case p_tier when 'free' then 3 when 'coach' then 20 else 999999 end,
         billing_interval = null, trial_ends_at = null, subscription_started_at = null, subscription_ends_at = null
   where id = p_coach_id
     and not (stripe_subscription_id is not null and subscription_status in ('trialing', 'active', 'past_due', 'paused'));
  if not found then raise exception 'PAYS_THROUGH_STRIPE'; end if;
  perform set_config('coachhub.allow_plan_write', 'off', true);
  perform log_admin_action('plan_' || p_tier, p_coach_id, null);
end $$;

create or replace function public.admin_sales(p_since timestamptz default null, p_limit integer default 30, p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform require_admin();
  return jsonb_build_object(
    'totals', (select coalesce(jsonb_agg(to_jsonb(t) order by t.gross desc), '[]') from (
        select currency, sum(amount_cents) as gross, sum(refunded_cents) as refunded, sum(fee_cents) as fee, count(*) as payments
          from store_payments where p_since is null or paid_at >= p_since group by currency) t),
    'subscriptions', (select count(*) from store_orders where status = 'active' and stripe_subscription_id is not null),
    'behind', (select count(*) from store_orders where status = 'past_due'),
    'paying_coaches', (select count(*) from coach_profiles where stripe_subscription_id is not null and subscription_status = 'active'),
    'trial_coaches', (select count(*) from coach_profiles where stripe_subscription_id is not null and subscription_status = 'trialing'),
    'free_plan_coaches', (select count(*) from coach_profiles where stripe_subscription_id is null and subscription_tier <> 'free'),
    'total', (select count(*) from store_payments where p_since is null or paid_at >= p_since),
    'items', (select coalesce(jsonb_agg(to_jsonb(i) order by i.paid_at desc, i.id), '[]') from (
        select y.id, y.amount_cents, y.fee_cents, y.refunded_cents, y.currency, y.paid_at, o.title, o.kind,
               c.display_name as coach, b.display_name as buyer
          from store_payments y join store_orders o on o.id = y.order_id
          join profiles c on c.id = y.coach_id join profiles b on b.id = y.buyer_id
         where p_since is null or y.paid_at >= p_since
         order by y.paid_at desc, y.id limit least(greatest(p_limit, 1), 100) offset greatest(p_offset, 0)) i));
end $$;

create or replace function public.admin_errors()
returns setof public.app_errors language plpgsql stable security definer set search_path = public as $$
begin
  perform require_admin();
  return query select * from app_errors order by last_seen desc limit 200;
end $$;

-- If a cleared error happens again it comes back as new, with a fresh alert.
create or replace function public.admin_clear_error(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform require_admin();
  delete from app_errors where id = p_id;
end $$;

-- ─── 7. Let admin_set_free_plan past the guard on a coach's plan (otherwise as in 20270108) ──
create or replace function public.guard_coach_billing()
returns trigger language plpgsql set search_path = public as $$
begin
  if coalesce(auth.role(), '') not in ('authenticated', 'anon') then return new; end if;
  if current_setting('coachhub.allow_plan_write', true) = 'on' then return new; end if;
  if tg_op = 'INSERT' then
    new.is_verified := false; new.subscription_tier := 'free'; new.subscription_status := 'inactive';
    new.stripe_customer_id := null; new.stripe_subscription_id := null; new.is_beta_user := false;
    new.trial_ends_at := null; new.subscription_started_at := null; new.subscription_ends_at := null;
    new.athlete_limit := 3; new.bonus_seats_granted := 0;
    return new;
  end if;
  if (new.is_verified, new.subscription_tier, new.subscription_status, new.stripe_customer_id, new.stripe_subscription_id,
      new.is_beta_user, new.trial_ends_at, new.subscription_started_at, new.subscription_ends_at, new.athlete_limit)
     is distinct from
     (old.is_verified, old.subscription_tier, old.subscription_status, old.stripe_customer_id, old.stripe_subscription_id,
      old.is_beta_user, old.trial_ends_at, old.subscription_started_at, old.subscription_ends_at, old.athlete_limit)
     -- the app hands out three bonus seats once, on the Coach plan
     or (new.bonus_seats_granted is distinct from old.bonus_seats_granted
         and not (old.bonus_seats_granted = 0 and new.bonus_seats_granted = 3 and old.subscription_tier = 'coach')) then
    raise exception 'Your plan can only be changed from Billing' using errcode = '42501';
  end if;
  return new;
end $$;

-- ─── 8. Who may call what ───────────────────────────────────────────
-- Helpers: only from the functions above
revoke all on function public.require_admin(), public.log_admin_action(text, uuid, text),
  public.set_content_removed(text, uuid, boolean) from public, anon, authenticated;
-- Signed-in people can call these, and get NOT_ADMIN unless they are one
revoke all on function public.is_app_admin(), public.i_am_suspended(), public.can_review_file(text),
  public.admin_overview(), public.admin_reports(boolean, integer, integer), public.admin_resolve_report(text, uuid, text, text),
  public.admin_restore_content(text, uuid), public.admin_people(text, text, integer, integer), public.admin_person(uuid),
  public.admin_suspend(uuid, text), public.admin_unsuspend(uuid), public.admin_set_free_plan(uuid, text),
  public.admin_sales(timestamptz, integer, integer), public.admin_errors(), public.admin_clear_error(uuid) from public, anon;
grant execute on function public.is_app_admin(), public.i_am_suspended(), public.can_review_file(text),
  public.admin_overview(), public.admin_reports(boolean, integer, integer), public.admin_resolve_report(text, uuid, text, text),
  public.admin_restore_content(text, uuid), public.admin_people(text, text, integer, integer), public.admin_person(uuid),
  public.admin_suspend(uuid, text), public.admin_unsuspend(uuid), public.admin_set_free_plan(uuid, text),
  public.admin_sales(timestamptz, integer, integer), public.admin_errors(), public.admin_clear_error(uuid) to authenticated;

commit;
