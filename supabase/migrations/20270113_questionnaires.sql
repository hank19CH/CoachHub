-- ════════════════════════════════════════════════════════════════════
-- Questionnaires a coach builds and sends.
--   * Only to athletes who accepted that coach. The athlete can say no thanks, or skip any question.
--   * Answers are kept only when the athlete saves them, with the questions as they were asked.
--   * A coach sees a set of answers only if the athlete shares that set with them, and only while they coach them.
--   * The coach is never told that answers were saved without being shared.
-- Follows the pattern of 20270112_coach_access. Idempotent.
-- ════════════════════════════════════════════════════════════════════

begin;

-- 1. The form a coach writes. See src/utils/questionnaire.ts for what is in a question.
create table if not exists public.questionnaires (
  id         uuid primary key default gen_random_uuid(),
  coach_id   uuid not null references public.profiles(id) on delete cascade,
  title      text not null check (char_length(btrim(title)) between 1 and 120),
  reason     text not null check (char_length(btrim(reason)) between 1 and 500), -- why the coach asks: shown before the first question
  questions  jsonb not null check (jsonb_typeof(questions) = 'array' and jsonb_array_length(questions) between 1 and 50
                                   and pg_column_size(questions) < 60000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists questionnaires_coach on public.questionnaires (coach_id);

-- 2. Sent to one athlete, once or repeating. Nothing is scheduled: what is due is worked out from the dates.
create table if not exists public.questionnaire_sends (
  id               uuid primary key default gen_random_uuid(),
  questionnaire_id uuid not null references public.questionnaires(id) on delete cascade,
  coach_id         uuid not null references public.profiles(id) on delete cascade,
  athlete_id       uuid not null references public.profiles(id) on delete cascade,
  start_date       date not null,
  every_days       int check (every_days in (1, 7, 28)), -- empty: once
  created_at       timestamptz not null default now(),
  ended_at         timestamptz,
  ended_by         text check (ended_by in ('athlete', 'coach', 'link'))
);
create unique index if not exists questionnaire_sends_one_open on public.questionnaire_sends (questionnaire_id, athlete_id) where ended_at is null;
create index if not exists questionnaire_sends_athlete on public.questionnaire_sends (athlete_id);
create index if not exists questionnaire_sends_coach on public.questionnaire_sends (coach_id);

-- 3. Answers belong to the athlete and outlive the form, the send and the coach.
create table if not exists public.questionnaire_answers (
  id          uuid primary key default gen_random_uuid(),
  athlete_id  uuid not null references public.profiles(id) on delete cascade,
  send_id     uuid references public.questionnaire_sends(id) on delete set null,
  form_id     uuid not null, -- groups a history; no foreign key, so it survives the form
  asked_by    text not null, -- the coach's name at the time
  title       text not null,
  questions   jsonb not null,
  answers     jsonb not null check (jsonb_typeof(answers) = 'object' and pg_column_size(answers) < 60000),
  notice      text not null, -- the wording the athlete agreed to when saving
  answered_on date not null,
  created_at  timestamptz not null default now()
);
create unique index if not exists questionnaire_answers_one_a_day on public.questionnaire_answers (send_id, answered_on);
create index if not exists questionnaire_answers_athlete on public.questionnaire_answers (athlete_id, answered_on desc);

-- 4. The record of each yes. Rows are closed, never reused, and outlive deleted answers.
create table if not exists public.questionnaire_shares (
  id         uuid primary key default gen_random_uuid(),
  answer_id  uuid references public.questionnaire_answers(id) on delete set null,
  athlete_id uuid not null references public.profiles(id) on delete cascade,
  coach_id   uuid not null references public.profiles(id) on delete cascade,
  notice     text not null,
  shared_at  timestamptz not null default now(),
  stopped_at timestamptz
);
create unique index if not exists questionnaire_shares_one_open on public.questionnaire_shares (answer_id, coach_id) where stopped_at is null;
create index if not exists questionnaire_shares_coach on public.questionnaire_shares (coach_id, athlete_id);

create or replace function public.answers_shared_with_me(p_answer uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from questionnaire_shares s
                  where s.answer_id = p_answer and s.coach_id = auth.uid() and s.stopped_at is null and is_my_athlete(s.athlete_id));
$$;
create or replace function public.was_sent_to_me(p_questionnaire uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from questionnaire_sends where questionnaire_id = p_questionnaire and athlete_id = auth.uid() and ended_at is null);
$$;

-- 5. Who reads what. Coaches write their own forms; every other change goes through the functions below.
alter table public.questionnaires enable row level security;
alter table public.questionnaire_sends enable row level security;
alter table public.questionnaire_answers enable row level security;
alter table public.questionnaire_shares enable row level security;
revoke all on public.questionnaires, public.questionnaire_sends, public.questionnaire_answers, public.questionnaire_shares from anon, authenticated;
grant select, insert, update, delete on public.questionnaires to authenticated;
grant select on public.questionnaire_sends, public.questionnaire_answers, public.questionnaire_shares to authenticated;
grant delete on public.questionnaire_answers to authenticated;

drop policy if exists "Coaches keep their own forms" on public.questionnaires;
create policy "Coaches keep their own forms" on public.questionnaires for all to authenticated
  using (coach_id = (select auth.uid()))
  with check (coach_id = (select auth.uid()) and exists (select 1 from profiles where id = (select auth.uid()) and user_type = 'coach'));
drop policy if exists "Athletes read a form sent to them" on public.questionnaires;
create policy "Athletes read a form sent to them" on public.questionnaires for select to authenticated
  using (was_sent_to_me(id));

drop policy if exists "The coach and athlete of a send" on public.questionnaire_sends;
create policy "The coach and athlete of a send" on public.questionnaire_sends for select to authenticated
  using (athlete_id = (select auth.uid()) or (coach_id = (select auth.uid()) and is_my_athlete(athlete_id)));

drop policy if exists "Athletes read their answers, coaches when shared" on public.questionnaire_answers;
create policy "Athletes read their answers, coaches when shared" on public.questionnaire_answers for select to authenticated
  using (athlete_id = (select auth.uid()) or answers_shared_with_me(id));
drop policy if exists "Athletes delete their answers" on public.questionnaire_answers;
create policy "Athletes delete their answers" on public.questionnaire_answers for delete to authenticated
  using (athlete_id = (select auth.uid()));

drop policy if exists "Athletes see their answer sharing, coaches see theirs" on public.questionnaire_shares;
create policy "Athletes see their answer sharing, coaches see theirs" on public.questionnaire_shares for select to authenticated
  using (athlete_id = (select auth.uid()) or (coach_id = (select auth.uid()) and stopped_at is null and is_my_athlete(athlete_id)));

create or replace function public.touch_questionnaire()
returns trigger language plpgsql set search_path = public as $$
begin new.updated_at = now(); return new; end $$;
create or replace trigger touch_questionnaire before update on public.questionnaires
  for each row execute function public.touch_questionnaire();

-- Deleting answers closes the record of who could see them. When the whole account goes, the record goes with it.
create or replace function public.close_answer_shares()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update questionnaire_shares set stopped_at = now() where answer_id = old.id and stopped_at is null
     and exists (select 1 from profiles where id = old.athlete_id);
  return old;
end $$;
create or replace trigger close_answer_shares before delete on public.questionnaire_answers
  for each row execute function public.close_answer_shares();

-- 6. The wording lives here, so what is shown and what is recorded can't drift apart.
create or replace function public.sharing_notices()
returns table (kind text, notice text) language sql immutable as $$
  values
    ('check_ins', 'Your daily check-ins, past and new: how ready you feel, sleep, energy, soreness and stress. This is health information. Your coach uses it to plan and adjust your training. You can stop at any time in Settings, and they lose access straight away.'),
    ('personal_bests', 'All your personal bests, past and new, including ones from outside this coach''s sessions. Your coach uses them to plan your training. You can stop at any time in Settings.'),
    ('goals', 'Your events and goals, as you gave them when you signed up. Your coach uses them to plan your training. You can stop at any time in Settings.'),
    ('keep_check_ins', 'CoachHub keeps your daily check-ins: how ready you feel, sleep, energy, soreness and stress. This is health information, kept so you can see your own history. No coach can see it unless you say yes to that coach. Supabase stores it for us. You can delete one entry, or delete them all and stop, at any time under Progress on your dashboard.'),
    ('keep_answers', 'If you save, CoachHub keeps your answers, the questions and the date, so you can see your own history. Answers about your body, injuries or how you feel are health information. No coach can see them unless you share them. Supabase stores them for us. You can skip any question, and delete your answers at any time under Questionnaires.'),
    ('share_answers', 'If you share, your coach sees these answers, the questions and the date, and uses them to plan and adjust your training. They may include health information. You can stop at any time under Questionnaires, and they lose access straight away.');
$$;

-- 7. A coach sends a form. Skips anyone who has it already, or said no to it in the last 30 days. Returns how many got it.
create or replace function public.send_questionnaire(p_questionnaire uuid, p_athletes uuid[], p_start date, p_every int)
returns int language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  sent int;
begin
  if not exists (select 1 from questionnaires where id = p_questionnaire and coach_id = me) then
    raise exception 'NOT_YOURS';
  end if;
  if p_start is null or p_start < current_date - 1 or p_start > current_date + 366 then -- a day's grace for time zones
    raise exception 'BAD_START';
  end if;
  with new_sends as (
    insert into questionnaire_sends (questionnaire_id, coach_id, athlete_id, start_date, every_days)
    select p_questionnaire, me, a, p_start, p_every
      from (select distinct unnest(p_athletes) a) x
     where is_my_athlete(a)
       and not exists (select 1 from questionnaire_sends s where s.questionnaire_id = p_questionnaire and s.athlete_id = a
                          and s.ended_by = 'athlete' and s.ended_at > now() - interval '30 days')
    on conflict (questionnaire_id, athlete_id) where ended_at is null do nothing
    returning id, athlete_id
  ), told as (
    insert into notifications (user_id, actor_id, type, title, message, action_url)
    select n.athlete_id, me, 'questionnaire', p.display_name || ' sent you a questionnaire',
           'You choose whether to answer and whether to share.', '/questionnaires/' || n.id
      from new_sends n, profiles p where p.id = me and p_start <= current_date + 1
  )
  select count(*) into sent from new_sends;
  return sent;
end $$;

-- 8. Either side ends a send. Saved answers stay with the athlete.
create or replace function public.end_questionnaire(p_send uuid)
returns void language sql security definer set search_path = public as $$
  update questionnaire_sends set ended_at = now(), ended_by = case when athlete_id = auth.uid() then 'athlete' else 'coach' end
   where id = p_send and ended_at is null and auth.uid() in (athlete_id, coach_id);
$$;

-- 9. Share one set of answers with a coach the athlete has accepted, or stop.
create or replace function public.share_answers(p_answer uuid, p_coach uuid, p_share boolean, p_notice text)
returns void language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  what text;
begin
  select title into what from questionnaire_answers where id = p_answer and athlete_id = me;
  if not found then
    raise exception 'NOT_YOURS';
  end if;
  if not p_share then
    update questionnaire_shares set stopped_at = now() where answer_id = p_answer and coach_id = p_coach and stopped_at is null;
    return;
  end if;
  if not exists (select 1 from coach_athletes where coach_id = p_coach and athlete_id = me and status = 'active') then
    raise exception 'NOT_CONNECTED';
  end if;
  perform check_notice('share_answers', p_notice);
  insert into questionnaire_shares (answer_id, athlete_id, coach_id, notice) values (p_answer, me, p_coach, p_notice)
  on conflict (answer_id, coach_id) where stopped_at is null do nothing;
  if not found then return; end if;

  -- One unread notice per athlete is enough: a daily form would otherwise fill the coach's list
  insert into notifications (user_id, actor_id, type, title, message, action_url)
  select p_coach, me, 'questionnaire_answer', display_name || ' shared answers with you', what, '/coach/athletes/' || me
    from profiles where id = me
     and not exists (select 1 from notifications where user_id = p_coach and actor_id = me and type = 'questionnaire_answer' and not is_read);
end $$;

-- 10. The athlete saves, and shares with the coach who asked if they choose to: both or neither.
create or replace function public.save_answers(p_send uuid, p_seen timestamptz, p_day date, p_answers jsonb, p_notice text, p_share_notice text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  s questionnaire_sends;
  f questionnaires;
  saved uuid;
begin
  select * into s from questionnaire_sends where id = p_send and athlete_id = me and ended_at is null;
  if not found then
    raise exception 'NOT_OPEN';
  end if;
  if p_day is null or p_day < s.start_date or p_day not between current_date - 1 and current_date + 1 then
    raise exception 'BAD_DAY';
  end if;
  if s.every_days is null and exists (select 1 from questionnaire_answers where send_id = p_send) then
    raise exception 'ALREADY_ANSWERED';
  end if;
  select * into f from questionnaires where id = s.questionnaire_id;
  if f.updated_at <> p_seen then
    raise exception 'FORM_CHANGED'; -- the coach edited it meanwhile: don't file answers under other questions
  end if;
  if p_answers = '{}'::jsonb or exists (select 1 from jsonb_object_keys(p_answers) k
                                         where not exists (select 1 from jsonb_array_elements(f.questions) q where q->>'id' = k)) then
    raise exception 'BAD_ANSWERS';
  end if;
  perform check_notice('keep_answers', p_notice);
  insert into questionnaire_answers (athlete_id, send_id, form_id, asked_by, title, questions, answers, notice, answered_on)
  select me, p_send, f.id, p.display_name, f.title, f.questions, p_answers, p_notice, p_day from profiles p where p.id = s.coach_id
  returning id into saved;
  if p_share_notice is not null then
    perform share_answers(saved, s.coach_id, true, p_share_notice);
  end if;
  return saved;
end $$;

-- 11. When coaching ends, so do the coach's questionnaires and everything shared with them.
create or replace function public.coach_link_over()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update data_shares set status = 'ended', closed_at = now()
   where athlete_id = old.athlete_id and coach_id = old.coach_id and status in ('requested', 'approved');
  update questionnaire_shares set stopped_at = now()
   where athlete_id = old.athlete_id and coach_id = old.coach_id and stopped_at is null;
  update questionnaire_sends set ended_at = now(), ended_by = 'link'
   where athlete_id = old.athlete_id and coach_id = old.coach_id and ended_at is null;
  delete from plan_athletes pa using plans p
   where p.id = pa.plan_id and p.coach_id = old.coach_id and pa.athlete_id = old.athlete_id;
  delete from group_members gm using groups g
   where g.id = gm.group_id and g.coach_id = old.coach_id and gm.athlete_id = old.athlete_id;
  return null;
end $$;

drop policy if exists "Only CoachHub sends its own notices" on public.notifications;
create policy "Only CoachHub sends its own notices" on public.notifications as restrictive for insert to anon, authenticated
  with check (type not in ('moderation', 'new_report', 'app_error', 'access_request', 'access_answer', 'questionnaire', 'questionnaire_answer'));

do $$ declare f text; begin
  foreach f in array array['answers_shared_with_me(uuid)', 'was_sent_to_me(uuid)', 'send_questionnaire(uuid, uuid[], date, int)',
    'end_questionnaire(uuid)', 'share_answers(uuid, uuid, boolean, text)', 'save_answers(uuid, timestamptz, date, jsonb, text, text)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

commit;
