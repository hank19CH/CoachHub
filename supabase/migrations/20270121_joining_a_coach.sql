-- ════════════════════════════════════════════════════════════════════
-- Joining a coach: one welcome package per coach, delivered to the athlete as one checklist.
--   * The coach writes it once: a message, links, equipment, questionnaires and document requests.
--   * It goes out by itself the first time an athlete joins the roster (purchase, application or invite), or by hand.
--   * It asks for nothing new: questionnaires and document requests are the ones from 20270113 and 20270115, with the
--     same yes or no. Only the athlete sees what they ticked.
--   * A program can now add its buyer to the roster, if the coach chooses. Buyers are told before they pay.
-- Idempotent.
-- ════════════════════════════════════════════════════════════════════

begin;

-- 1. What the coach writes
create or replace function public.package_lists_ok(p_equipment text[], p_links jsonb, p_documents jsonb)
returns boolean language sql immutable as $$
  select cardinality(p_equipment) <= 40
     and not exists (select 1 from unnest(p_equipment) e where e is null or char_length(btrim(e)) not between 1 and 200)
     and case when jsonb_typeof(p_links) = 'array' and jsonb_typeof(p_documents) = 'array' then
           jsonb_array_length(p_links) <= 10 and jsonb_array_length(p_documents) <= 5
           and not exists (select 1 from jsonb_array_elements(p_links) l
                            where coalesce(char_length(btrim(l->>'title')) not between 1 and 120, true)
                               or coalesce(l->>'url' !~ '^https?://' or char_length(l->>'url') > 500, true))
           -- Same limits as document_requests, so sending can't fail on them later
           and not exists (select 1 from jsonb_array_elements(p_documents) d
                            where coalesce(char_length(btrim(d->>'what')) not between 1 and 120, true)
                               or coalesce(char_length(btrim(d->>'reason')) not between 1 and 300, true))
         else false end;
$$;

create table if not exists public.coach_packages (
  coach_id          uuid primary key references public.profiles(id) on delete cascade,
  auto_send         boolean not null default true, -- send it when an athlete joins
  message           text not null check (char_length(btrim(message)) between 1 and 4000),
  links             jsonb not null default '[]',   -- [{title, url}]: videos, guides
  equipment         text[] not null default '{}',
  questionnaire_ids uuid[] not null default '{}' check (cardinality(questionnaire_ids) <= 10), -- deleted forms are skipped
  documents         jsonb not null default '[]',   -- [{what, reason}]
  updated_at        timestamptz not null default now(),
  constraint coach_packages_lists check (package_lists_ok(equipment, links, documents)
                                         and pg_column_size(links) < 20000 and pg_column_size(documents) < 20000)
);
alter table public.coach_packages enable row level security;
revoke all on public.coach_packages from anon, authenticated;
grant select, insert, update, delete on public.coach_packages to authenticated;
drop policy if exists "Coaches keep their own package" on public.coach_packages;
create policy "Coaches keep their own package" on public.coach_packages for all to authenticated
  using (coach_id = (select auth.uid()))
  with check (coach_id = (select auth.uid()) and exists (select 1 from profiles where id = (select auth.uid()) and user_type = 'coach'));

-- 2. What one athlete got: a copy, so later edits don't change it under them
create table if not exists public.coach_welcomes (
  id         uuid primary key default gen_random_uuid(),
  coach_id   uuid not null references public.profiles(id) on delete cascade,
  athlete_id uuid not null references public.profiles(id) on delete cascade,
  message    text not null,
  links      jsonb not null,
  equipment  text[] not null,
  created_at timestamptz not null default now(),
  -- The athlete's side
  got        text[] not null default '{}' check (got <@ equipment),
  read_at    timestamptz,
  sharing_at timestamptz, -- opened the sharing choices
  closed_at  timestamptz  -- put away, replaced, or coaching ended
);
create unique index if not exists coach_welcomes_one_open on public.coach_welcomes (coach_id, athlete_id) where closed_at is null;
create index if not exists coach_welcomes_athlete on public.coach_welcomes (athlete_id);
alter table public.coach_welcomes enable row level security;
revoke all on public.coach_welcomes from anon, authenticated;
grant select, update (got, read_at, sharing_at, closed_at) on public.coach_welcomes to authenticated;
drop policy if exists "Athletes read their welcome" on public.coach_welcomes;
create policy "Athletes read their welcome" on public.coach_welcomes for select to authenticated using (athlete_id = (select auth.uid()));
drop policy if exists "Athletes tick off their welcome" on public.coach_welcomes;
create policy "Athletes tick off their welcome" on public.coach_welcomes for update to authenticated
  using (athlete_id = (select auth.uid()) and closed_at is null) with check (athlete_id = (select auth.uid()));

alter table public.questionnaire_sends add column if not exists welcome_id uuid references public.coach_welcomes(id) on delete cascade;
alter table public.document_requests add column if not exists welcome_id uuid references public.coach_welcomes(id) on delete cascade;
create index if not exists questionnaire_sends_welcome on public.questionnaire_sends (welcome_id);
create index if not exists document_requests_welcome on public.document_requests (welcome_id);

-- A package can ask for several documents. Outside it, still one open request at a time.
drop index if exists public.document_requests_one_open;
create unique index document_requests_one_open on public.document_requests (coach_id, athlete_id) where closed_at is null and welcome_id is null;

-- As in 20270117; only the "on conflict" line follows the new index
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
  on conflict (coach_id, athlete_id) where closed_at is null and welcome_id is null do nothing;
  if not found then
    raise exception 'ALREADY_ASKED';
  end if;
  insert into notifications (user_id, actor_id, type, title, message, action_url)
  select p_athlete, me, 'access_request', display_name || ' asks for a document',
         'You choose whether to share one.', '/documents'
    from profiles where id = me;
end $$;

-- 3. Delivery. Called only by the two functions below, which check who may.
create or replace function public.deliver_welcome(p_coach uuid, p_athlete uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  k coach_packages;
  w uuid;
begin
  select * into k from coach_packages where coach_id = p_coach;
  if not found then return; end if;

  update coach_welcomes set closed_at = now() where coach_id = p_coach and athlete_id = p_athlete and closed_at is null;
  insert into coach_welcomes (coach_id, athlete_id, message, links, equipment)
  values (p_coach, p_athlete, k.message, k.links, k.equipment) returning id into w;

  -- Yesterday, because it may still be yesterday where the athlete is. A form they already have joins the checklist.
  insert into questionnaire_sends (questionnaire_id, coach_id, athlete_id, start_date, welcome_id)
  select id, p_coach, p_athlete, current_date - 1, w from questionnaires where coach_id = p_coach and id = any (k.questionnaire_ids)
  on conflict (questionnaire_id, athlete_id) where ended_at is null do update set welcome_id = excluded.welcome_id;

  update document_requests r set welcome_id = w
   where r.coach_id = p_coach and r.athlete_id = p_athlete and r.closed_at is null
     and r.what in (select btrim(d->>'what') from jsonb_array_elements(k.documents) d);
  insert into document_requests (coach_id, athlete_id, what, reason, welcome_id)
  select p_coach, p_athlete, btrim(d->>'what'), btrim(d->>'reason'), w from jsonb_array_elements(k.documents) d
   where not exists (select 1 from document_requests r where r.welcome_id = w and r.what = btrim(d->>'what'));

  insert into notifications (user_id, actor_id, type, title, message, action_url)
  select p_athlete, p_coach, 'welcome', display_name || ' sent you a welcome checklist', 'Everything you need to get started, in one place.', '/welcome/' || w
    from profiles where id = p_coach;
end $$;

/* By hand: for athletes who were here before the package, or again after changing it */
create or replace function public.send_welcome(p_athlete uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
begin
  if is_my_athlete(p_athlete) is not true then
    raise exception 'NOT_CONNECTED';
  end if;
  if requests_paused(p_athlete, me) then
    raise exception 'PAUSED';
  end if;
  if not exists (select 1 from coach_packages where coach_id = me) then
    raise exception 'NO_PACKAGE';
  end if;
  perform deliver_welcome(me, p_athlete);
end $$;

/* When the coach last sent it. Not what the athlete has ticked: that is theirs. */
create or replace function public.welcome_sent(p_athlete uuid)
returns timestamptz language sql stable security definer set search_path = public as $$
  select max(created_at) from coach_welcomes where coach_id = auth.uid() and athlete_id = p_athlete and is_my_athlete(p_athlete);
$$;

/* By itself, once, however they joined */
create or replace function public.welcome_new_athlete()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and old.status = 'active' then return null; end if;
  if exists (select 1 from coach_packages where coach_id = new.coach_id and auto_send)
     and not exists (select 1 from coach_welcomes where coach_id = new.coach_id and athlete_id = new.athlete_id)
     and not requests_paused(new.athlete_id, new.coach_id) then
    perform deliver_welcome(new.coach_id, new.athlete_id);
  end if;
  return null;
exception when others then
  -- Someone who has paid must get in, whatever is wrong with the package. The coach can send it by hand.
  raise warning 'welcome package not sent: %', sqlerrm;
  return null;
end $$;
create or replace trigger welcome_new_athlete after insert or update of status on public.coach_athletes
  for each row when (new.status = 'active') execute function public.welcome_new_athlete();

-- 4. The athlete's open checklists, with how each part stands
create or replace function public.my_welcomes()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', w.id, 'coach', jsonb_build_object('id', p.id, 'display_name', p.display_name, 'avatar_url', p.avatar_url),
    'message', w.message, 'links', w.links, 'equipment', w.equipment, 'got', w.got,
    'read', w.read_at is not null, 'sharing', w.sharing_at is not null,
    'questionnaires', (
      select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'title', q.title, 'state',
               case when exists (select 1 from questionnaire_answers a where a.send_id = s.id) then 'done'
                    when s.ended_at is not null then 'declined' else 'open' end) order by s.created_at, q.title), '[]')
        from questionnaire_sends s join questionnaires q on q.id = s.questionnaire_id
       where s.welcome_id = w.id and s.ended_by is distinct from 'coach'),
    'documents', (
      select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'title', r.what, 'reason', r.reason, 'state',
               case r.closed_as when 'shared' then 'done' when 'declined' then 'declined' else 'open' end) order by r.created_at, r.what), '[]')
        from document_requests r where r.welcome_id = w.id and r.closed_as is distinct from 'withdrawn')
  ) order by w.created_at desc), '[]')
    from coach_welcomes w join profiles p on p.id = w.coach_id
   where w.athlete_id = auth.uid() and w.closed_at is null;
$$;

-- 5. When coaching ends, the checklist goes too. Otherwise as in 20270115.
create or replace function public.coach_link_over()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update data_shares set status = 'ended', closed_at = now()
   where athlete_id = old.athlete_id and coach_id = old.coach_id and status in ('requested', 'approved');
  update questionnaire_shares set stopped_at = now()
   where athlete_id = old.athlete_id and coach_id = old.coach_id and stopped_at is null;
  update questionnaire_sends set ended_at = now(), ended_by = 'link'
   where athlete_id = old.athlete_id and coach_id = old.coach_id and ended_at is null;
  update document_shares set stopped_at = now()
   where athlete_id = old.athlete_id and coach_id = old.coach_id and stopped_at is null;
  update document_requests set closed_at = now(), closed_as = 'link'
   where athlete_id = old.athlete_id and coach_id = old.coach_id and closed_at is null;
  update coach_welcomes set closed_at = now()
   where athlete_id = old.athlete_id and coach_id = old.coach_id and closed_at is null;
  delete from plan_athletes pa using plans p
   where p.id = pa.plan_id and p.coach_id = old.coach_id and pa.athlete_id = old.athlete_id;
  delete from group_members gm using groups g
   where g.id = gm.group_id and g.coach_id = old.coach_id and gm.athlete_id = old.athlete_id;
  return null;
end $$;

drop policy if exists "Only CoachHub sends its own notices" on public.notifications;
create policy "Only CoachHub sends its own notices" on public.notifications as restrictive for insert to anon, authenticated
  with check (type not in ('moderation', 'new_report', 'app_error', 'access_request', 'access_answer', 'questionnaire', 'questionnaire_answer', 'shared_deleted', 'training_note', 'welcome'));

-- 6. Programs that add the buyer to the roster. The order keeps what was true when they paid.
alter table public.store_products add column if not exists joins_roster boolean not null default false;
alter table public.store_products drop constraint if exists store_products_joins_roster;
alter table public.store_products add constraint store_products_joins_roster check (not joins_roster or kind = 'program');
alter table public.store_orders add column if not exists joins_roster boolean not null default false;

do $$ declare f text; begin
  foreach f in array array['send_welcome(uuid)', 'welcome_sent(uuid)', 'my_welcomes()'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
revoke all on function public.deliver_welcome(uuid, uuid), public.welcome_new_athlete() from public, anon, authenticated;

commit;
