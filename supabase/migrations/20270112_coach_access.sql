-- ════════════════════════════════════════════════════════════════════
-- What a coach can see. The rule:
--   * no accepted link: only what is on the athlete's public profile
--   * accepted link: also what the athlete does with the sessions that coach assigned
--   * anything more (check-ins, all personal bests, goals): only once the athlete has said yes,
--     to that coach, for that kind of information. The answer and the wording shown are kept.
-- Also: athletes agree before check-ins are kept. Idempotent.
-- ════════════════════════════════════════════════════════════════════

begin;

create or replace function public.is_my_athlete(p_athlete uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from coach_athletes
                  where coach_id = auth.uid() and athlete_id = p_athlete and status = 'active');
$$;

-- 1. The record of what was asked, answered and stopped. One row per ask or yes; rows are closed, never reused.
create table if not exists public.data_shares (
  id           uuid primary key default gen_random_uuid(),
  athlete_id   uuid not null references public.profiles(id) on delete cascade,
  coach_id     uuid not null references public.profiles(id) on delete cascade,
  kind         text not null check (kind in ('check_ins', 'personal_bests', 'goals')),
  status       text not null check (status in ('requested', 'approved', 'declined', 'stopped', 'ended')), -- ended: the coaching link ended
  notice       text,         -- the wording the athlete saw when answering
  requested_at timestamptz,  -- empty when the athlete shared without being asked
  answered_at  timestamptz,
  closed_at    timestamptz
);
create unique index if not exists data_shares_one_open on public.data_shares (athlete_id, coach_id, kind)
  where status in ('requested', 'approved');
create index if not exists data_shares_coach on public.data_shares (coach_id, athlete_id);

alter table public.data_shares enable row level security;
-- Read only: every change goes through the functions below, so nobody can write a yes for someone else
revoke all on public.data_shares from anon, authenticated;
grant select on public.data_shares to authenticated;
drop policy if exists "Athletes see their sharing, coaches see theirs" on public.data_shares;
create policy "Athletes see their sharing, coaches see theirs" on public.data_shares for select to authenticated
  using (athlete_id = (select auth.uid()) or (coach_id = (select auth.uid()) and is_my_athlete(athlete_id)));

create table if not exists public.check_in_consents (
  id           uuid primary key default gen_random_uuid(),
  athlete_id   uuid not null references public.profiles(id) on delete cascade,
  notice       text not null,
  agreed_at    timestamptz not null default now(),
  withdrawn_at timestamptz
);
create unique index if not exists check_in_consents_one_open on public.check_in_consents (athlete_id) where withdrawn_at is null;
alter table public.check_in_consents enable row level security;
revoke all on public.check_in_consents from anon, authenticated;
grant select on public.check_in_consents to authenticated;
drop policy if exists "Athletes see their own consent" on public.check_in_consents;
create policy "Athletes see their own consent" on public.check_in_consents for select to authenticated
  using (athlete_id = (select auth.uid()));

-- 2. The wording lives here, so what is shown and what is recorded can't drift apart.
create or replace function public.sharing_notices()
returns table (kind text, notice text) language sql immutable as $$
  values
    ('check_ins', 'Your daily check-ins, past and new: how ready you feel, sleep, energy, soreness and stress. This is health information. Your coach uses it to plan and adjust your training. You can stop at any time in Settings, and they lose access straight away.'),
    ('personal_bests', 'All your personal bests, past and new, including ones from outside this coach''s sessions. Your coach uses them to plan your training. You can stop at any time in Settings.'),
    ('goals', 'Your events and goals, as you gave them when you signed up. Your coach uses them to plan your training. You can stop at any time in Settings.'),
    ('keep_check_ins', 'CoachHub keeps your daily check-ins: how ready you feel, sleep, energy, soreness and stress. This is health information, kept so you can see your own history. No coach can see it unless you say yes to that coach. Supabase stores it for us. You can delete one entry, or delete them all and stop, at any time under Progress on your dashboard.');
$$;

create or replace function public.check_notice(p_kind text, p_notice text)
returns void language plpgsql stable set search_path = public as $$
begin
  if not exists (select 1 from sharing_notices() n where n.kind = p_kind and n.notice = p_notice) then
    raise exception 'NOTICE_CHANGED'; -- an old copy of the app: show the current wording first
  end if;
end $$;

-- 3. A coach asks. Only a coach the athlete has accepted, and not again within 30 days of a no.
create or replace function public.request_access(p_athlete uuid, p_kind text)
returns void language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
begin
  if not is_my_athlete(p_athlete) then
    raise exception 'NOT_CONNECTED';
  end if;
  if exists (select 1 from data_shares where athlete_id = p_athlete and coach_id = me and kind = p_kind
                and status in ('declined', 'stopped') and closed_at > now() - interval '30 days') then
    raise exception 'ASKED_RECENTLY';
  end if;
  insert into data_shares (athlete_id, coach_id, kind, status, requested_at)
  values (p_athlete, me, p_kind, 'requested', now())
  on conflict (athlete_id, coach_id, kind) where status in ('requested', 'approved') do nothing;
  if not found then return; end if; -- already asked or already shared

  insert into notifications (user_id, actor_id, type, title, message, action_url)
  select p_athlete, me, 'access_request', display_name || ' asks to see your '
         || case p_kind when 'check_ins' then 'check-ins' when 'personal_bests' then 'personal bests' else 'goals' end,
         'Nothing is shared unless you say yes.', '/settings/sharing'
    from profiles where id = me;
end $$;

-- 4. The athlete answers, shares without being asked, or stops.
create or replace function public.set_sharing(p_coach uuid, p_kind text, p_share boolean, p_notice text)
returns void language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
begin
  if not p_share then
    update data_shares set status = case status when 'requested' then 'declined' else 'stopped' end,
           answered_at = coalesce(answered_at, now()), closed_at = now(), notice = coalesce(notice, p_notice)
     where athlete_id = me and coach_id = p_coach and kind = p_kind and status in ('requested', 'approved');
    return;
  end if;

  if not exists (select 1 from coach_athletes where coach_id = p_coach and athlete_id = me and status = 'active') then
    raise exception 'NOT_CONNECTED';
  end if;
  perform check_notice(p_kind, p_notice);
  insert into data_shares as s (athlete_id, coach_id, kind, status, notice, answered_at)
  values (me, p_coach, p_kind, 'approved', p_notice, now())
  on conflict (athlete_id, coach_id, kind) where status in ('requested', 'approved')
  do update set status = 'approved', notice = excluded.notice, answered_at = now() where s.status = 'requested';
  if not found then return; end if;

  insert into notifications (user_id, actor_id, type, title, message, action_url)
  select p_coach, me, 'access_answer', display_name || ' now shares their '
         || case p_kind when 'check_ins' then 'check-ins' when 'personal_bests' then 'personal bests' else 'goals' end || ' with you',
         'They can stop at any time.', '/coach/athletes/' || me
    from profiles where id = me;
end $$;

create or replace function public.agree_to_check_ins(p_notice text)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform check_notice('keep_check_ins', p_notice);
  insert into check_in_consents (athlete_id, notice) values (auth.uid(), p_notice)
  on conflict (athlete_id) where withdrawn_at is null do nothing;
end $$;

/* Deletes every check-in, stops sharing them and withdraws the yes, together. */
create or replace function public.stop_check_ins()
returns void language sql security definer set search_path = public as $$
  delete from readiness_logs where athlete_id = auth.uid();
  update check_in_consents set withdrawn_at = now() where athlete_id = auth.uid() and withdrawn_at is null;
  update data_shares set status = case status when 'requested' then 'declined' else 'stopped' end,
         answered_at = coalesce(answered_at, now()), closed_at = now()
   where athlete_id = auth.uid() and kind = 'check_ins' and status in ('requested', 'approved');
$$;

create or replace function public.is_shared_with_me(p_athlete uuid, p_kind text)
returns boolean language sql stable security definer set search_path = public as $$
  select is_my_athlete(p_athlete)
     and exists (select 1 from data_shares where athlete_id = p_athlete and coach_id = auth.uid()
                    and kind = p_kind and status = 'approved');
$$;

-- 5. Check-ins: the athlete, and coaches they said yes to. None are kept before the athlete agrees.
drop policy if exists "Athletes see own readiness, coaches see their athletes" on public.readiness_logs;
drop policy if exists "Athletes see own check-ins, coaches when shared" on public.readiness_logs;
create policy "Athletes see own check-ins, coaches when shared" on public.readiness_logs for select to authenticated
  using (athlete_id = (select auth.uid()) or is_shared_with_me(athlete_id, 'check_ins'));

drop policy if exists "Check-ins need the athlete's consent" on public.readiness_logs;
create policy "Check-ins need the athlete's consent" on public.readiness_logs as restrictive for insert to authenticated
  with check (exists (select 1 from check_in_consents c where c.athlete_id = readiness_logs.athlete_id and c.withdrawn_at is null));

-- 6. Personal bests: a coach sees the ones set in sessions they assigned; the rest when shared.
drop policy if exists "Coaches can view their athletes PBs" on public.personal_bests;
drop policy if exists "Coaches see bests from their sessions or when shared" on public.personal_bests;
create policy "Coaches see bests from their sessions or when shared" on public.personal_bests for select to authenticated
  using (is_shared_with_me(athlete_id, 'personal_bests')
         or (is_my_athlete(athlete_id) and exists (
               select 1 from exercise_results r
                 join workout_completions c on c.id = r.completion_id
                 join workout_assignments a on a.id = c.assignment_id
                where r.id = personal_bests.exercise_result_id and a.coach_id = (select auth.uid()))));

-- 7. Sign-up details hold a date of birth, body size and an injury field, which no coach reads.
--    Events and goals come through this function once shared.
drop policy if exists "Athlete profiles viewable by self and coaches" on public.athlete_profiles;

create or replace function public.get_shared_goals(p_athlete uuid)
returns table (events text[], goals text[]) language sql stable security definer set search_path = public as $$
  select p.events, p.goals from athlete_profiles p
   where p.id = p_athlete and is_shared_with_me(p_athlete, 'goals');
$$;

-- 8. Results need an accepted link now, not just "a link that hasn't ended". Two gaps closed:
--    a coach could set an ended link back to pending, or send a session to someone who never accepted them.
--    (exercise_results and session_feedback follow what can be seen here.)
drop policy if exists "Former coaches lose access" on public.workout_completions;
drop policy if exists "Only the athlete and their accepted coach" on public.workout_completions;
create policy "Only the athlete and their accepted coach" on public.workout_completions as restrictive for all to authenticated
  using (athlete_id = (select auth.uid()) or is_my_athlete(athlete_id));
drop function if exists public.coach_link_ended(uuid, uuid);

drop policy if exists "Sessions go to accepted athletes" on public.workout_assignments;
create policy "Sessions go to accepted athletes" on public.workout_assignments as restrictive for insert to authenticated
  with check (athlete_id = (select auth.uid()) or is_my_athlete(athlete_id));

drop policy if exists "Coaches can update relationships" on public.coach_athletes;
create policy "Coaches can update relationships" on public.coach_athletes for update to authenticated
  using (coach_id = (select auth.uid()))
  with check (coach_id = (select auth.uid()) and status = 'inactive'); -- a coach can only end a link

-- 9. When a link ends, whoever ends it, so does the sharing. Plans and groups drop the athlete too,
--    or publishing to them would now be refused.
create or replace function public.coach_link_over()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update data_shares set status = 'ended', closed_at = now()
   where athlete_id = old.athlete_id and coach_id = old.coach_id and status in ('requested', 'approved');
  delete from plan_athletes pa using plans p
   where p.id = pa.plan_id and p.coach_id = old.coach_id and pa.athlete_id = old.athlete_id;
  delete from group_members gm using groups g
   where g.id = gm.group_id and g.coach_id = old.coach_id and gm.athlete_id = old.athlete_id;
  return null;
end $$;
create or replace trigger coach_link_over
  after update of status on public.coach_athletes
  for each row when (old.status = 'active' and new.status <> 'active')
  execute function public.coach_link_over();

-- 10. The day streak follows the profile it is shown on: private accounts keep it to accepted followers.
drop policy if exists "Anyone can view streaks" on public.user_streaks;
drop policy if exists "Streaks follow the profile" on public.user_streaks;
create policy "Streaks follow the profile" on public.user_streaks for select to authenticated
  using (user_id = (select auth.uid()) or can_see_post(user_id, 'public'));

-- 11. Notifications follow the same rule.
--     A first-ever best was announced to all of the athlete's coaches.
create or replace function public.notify_personal_best()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform create_notification(ca.coach_id, new.athlete_id, 'personal_best', 'personal_best', new.id,
            'Athlete set new PR!', p.display_name || ' set a new ' || new.pb_type || ' PR for ' || new.exercise_name,
            '/coach/athletes/' || new.athlete_id)
     from coach_athletes ca join profiles p on p.id = ca.athlete_id
    where ca.athlete_id = new.athlete_id and ca.status = 'active'
      and (exists (select 1 from data_shares s where s.athlete_id = ca.athlete_id and s.coach_id = ca.coach_id
                      and s.kind = 'personal_bests' and s.status = 'approved')
        or exists (select 1 from exercise_results r
                     join workout_completions c on c.id = r.completion_id
                     join workout_assignments a on a.id = c.assignment_id
                    where r.id = new.exercise_result_id and a.coach_id = ca.coach_id));
  return new;
end $$;

--     Finished sessions: told to the coach who assigned it, while the link is accepted.
create or replace function public.notify_workout_completion()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform create_notification(a.coach_id, new.athlete_id, 'workout_completed', 'workout_completion', new.id,
            case when new.has_pb then 'Athlete completed workout with PR!' else 'Athlete completed workout' end,
            p.display_name || ' completed "' || coalesce(w.name, 'Workout') || '"'
              || case when new.has_pb then ' and set a new personal best!' else '' end,
            '/coach/athletes')
     from workout_assignments a
     join workouts w on w.id = a.workout_id
     join profiles p on p.id = new.athlete_id
     join coach_athletes ca on ca.coach_id = a.coach_id and ca.athlete_id = new.athlete_id and ca.status = 'active'
    where a.id = new.assignment_id;
  return new;
end $$;

--     Requests can only come from request_access, so nobody can fake one.
drop policy if exists "Only CoachHub sends its own notices" on public.notifications;
create policy "Only CoachHub sends its own notices" on public.notifications as restrictive for insert to anon, authenticated
  with check (type not in ('moderation', 'new_report', 'app_error', 'access_request', 'access_answer'));

do $$ declare f text; begin
  foreach f in array array['is_my_athlete(uuid)', 'is_shared_with_me(uuid, text)', 'request_access(uuid, text)',
    'set_sharing(uuid, text, boolean, text)', 'agree_to_check_ins(text)', 'stop_check_ins()', 'get_shared_goals(uuid)',
    'sharing_notices()', 'check_notice(text, text)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

commit;
