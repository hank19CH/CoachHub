-- A no no longer stops a coach from asking again for 30 days. Instead, an athlete who gets too many requests
-- can pause one coach's requests for 2, 7 or 14 days, and end the pause early. Covers every kind of request:
-- check-ins, personal bests, goals, documents and new questionnaires. Questionnaires already running carry on.
-- Still one open request per item: the unique indexes on data_shares, document_requests and questionnaire_sends.
begin;

create table if not exists public.request_pauses (
  athlete_id uuid not null references public.profiles(id) on delete cascade,
  coach_id   uuid not null references public.profiles(id) on delete cascade,
  until      timestamptz not null,
  primary key (athlete_id, coach_id)
);
alter table public.request_pauses enable row level security;
revoke all on public.request_pauses from anon, authenticated;
grant select on public.request_pauses to authenticated; -- written only through pause_requests
drop policy if exists "The athlete and the paused coach" on public.request_pauses;
create policy "The athlete and the paused coach" on public.request_pauses for select to authenticated
  using (athlete_id = (select auth.uid()) or (coach_id = (select auth.uid()) and is_my_athlete(athlete_id)));

/* Used by the request functions below */
create or replace function public.requests_paused(p_athlete uuid, p_coach uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from request_pauses where athlete_id = p_athlete and coach_id = p_coach and until > now());
$$;
revoke all on function public.requests_paused(uuid, uuid) from public, anon, authenticated;

/* 2, 7 or 14 days from now; 0 ends the pause */
create or replace function public.pause_requests(p_coach uuid, p_days int)
returns void language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
begin
  if p_days = 0 then
    delete from request_pauses where athlete_id = me and coach_id = p_coach;
    return;
  end if;
  if p_days is null or p_days not in (2, 7, 14) then
    raise exception 'BAD_PAUSE';
  end if;
  if not exists (select 1 from coach_athletes where coach_id = p_coach and athlete_id = me and status = 'active') then
    raise exception 'NOT_CONNECTED';
  end if;
  insert into request_pauses values (me, p_coach, now() + make_interval(days => p_days))
  on conflict (athlete_id, coach_id) do update set until = excluded.until;
end $$;
revoke all on function public.pause_requests(uuid, int) from public, anon;
grant execute on function public.pause_requests(uuid, int) to authenticated;

-- The three ways to ask. Only the 30-day check changed.
create or replace function public.request_access(p_athlete uuid, p_kind text)
returns void language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
begin
  if not is_my_athlete(p_athlete) then
    raise exception 'NOT_CONNECTED';
  end if;
  if requests_paused(p_athlete, me) then
    raise exception 'PAUSED';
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

create or replace function public.request_document(p_athlete uuid, p_what text, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
begin
  if not is_my_athlete(p_athlete) then
    raise exception 'NOT_CONNECTED';
  end if;
  if requests_paused(p_athlete, me) then
    raise exception 'PAUSED';
  end if;
  insert into document_requests (coach_id, athlete_id, what, reason) values (me, p_athlete, btrim(p_what), btrim(p_reason))
  on conflict (coach_id, athlete_id) where closed_at is null do nothing;
  if not found then
    raise exception 'ALREADY_ASKED';
  end if;
  insert into notifications (user_id, actor_id, type, title, message, action_url)
  select p_athlete, me, 'access_request', display_name || ' asks for a document',
         'You choose whether to share one.', '/documents'
    from profiles where id = me;
end $$;

-- Skips anyone who has it already or has paused this coach. Returns how many got it.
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
       and not requests_paused(a, me)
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

commit;
