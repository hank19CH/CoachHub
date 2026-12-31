-- ════════════════════════════════════════════════════════════════════
-- My documents: reports, scans and advice an athlete keeps, and shares one at a time.
--   * Only the athlete adds a document. A coach they have accepted can ask for one.
--   * Files sit in a private bucket and are checked against these rules every time one is opened.
--   * When an athlete deletes something a coach could see, that coach is asked to delete their copies.
--     This covers documents, questionnaire answers, check-ins and closing an account.
-- Follows the pattern of 20270113_questionnaires. Idempotent.
-- ════════════════════════════════════════════════════════════════════

begin;

-- 1. The documents: a file, typed text, or both
create table if not exists public.athlete_documents (
  id         uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references public.profiles(id) on delete cascade,
  title      text not null check (char_length(btrim(title)) between 1 and 120),
  dated      date not null, -- the day the report or advice is from
  body       text check (char_length(body) between 1 and 20000),
  file_path  text unique,   -- <athlete>/<document> in the athlete-documents bucket
  file_type  text check (file_type in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')),
  notice     text not null, -- the wording the athlete agreed to when saving
  created_at timestamptz not null default now(),
  check (body is not null or file_path is not null),
  check ((file_path is null) = (file_type is null))
);
create index if not exists athlete_documents_athlete on public.athlete_documents (athlete_id, dated desc);

-- 2. The record of each yes. Rows are closed, never reused, and outlive the document.
create table if not exists public.document_shares (
  id          uuid primary key default gen_random_uuid(),
  document_id uuid references public.athlete_documents(id) on delete set null,
  athlete_id  uuid not null references public.profiles(id) on delete cascade,
  coach_id    uuid not null references public.profiles(id) on delete cascade,
  notice      text not null,
  shared_at   timestamptz not null default now(),
  stopped_at  timestamptz
);
create unique index if not exists document_shares_one_open on public.document_shares (document_id, coach_id) where stopped_at is null;
create index if not exists document_shares_coach on public.document_shares (coach_id, athlete_id);

-- 3. A coach asks for a document, one at a time
create table if not exists public.document_requests (
  id         uuid primary key default gen_random_uuid(),
  coach_id   uuid not null references public.profiles(id) on delete cascade,
  athlete_id uuid not null references public.profiles(id) on delete cascade,
  what       text not null check (char_length(btrim(what)) between 1 and 120),
  reason     text not null check (char_length(btrim(reason)) between 1 and 300), -- shown to the athlete before they answer
  created_at timestamptz not null default now(),
  closed_at  timestamptz,
  closed_as  text check (closed_as in ('shared', 'declined', 'withdrawn', 'link'))
);
create unique index if not exists document_requests_one_open on public.document_requests (coach_id, athlete_id) where closed_at is null;
create index if not exists document_requests_athlete on public.document_requests (athlete_id);

create or replace function public.document_shared_with_me(p_document uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from document_shares s
                  where s.document_id = p_document and s.coach_id = auth.uid() and s.stopped_at is null and is_my_athlete(s.athlete_id));
$$;
create or replace function public.can_open_document_file(p_name text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from athlete_documents where file_path = p_name and document_shared_with_me(id));
$$;

-- 4. Who reads what. Every change except deleting goes through the functions below.
alter table public.athlete_documents enable row level security;
alter table public.document_shares enable row level security;
alter table public.document_requests enable row level security;
revoke all on public.athlete_documents, public.document_shares, public.document_requests from anon, authenticated;
grant select, delete on public.athlete_documents to authenticated;
grant select on public.document_shares, public.document_requests to authenticated;

drop policy if exists "Athletes read their documents, coaches when shared" on public.athlete_documents;
create policy "Athletes read their documents, coaches when shared" on public.athlete_documents for select to authenticated
  using (athlete_id = (select auth.uid()) or document_shared_with_me(id));
drop policy if exists "Athletes delete their documents" on public.athlete_documents;
create policy "Athletes delete their documents" on public.athlete_documents for delete to authenticated
  using (athlete_id = (select auth.uid()));
drop policy if exists "Athletes see their document sharing, coaches see theirs" on public.document_shares;
create policy "Athletes see their document sharing, coaches see theirs" on public.document_shares for select to authenticated
  using (athlete_id = (select auth.uid()) or (coach_id = (select auth.uid()) and stopped_at is null and is_my_athlete(athlete_id)));
drop policy if exists "The coach and athlete of a request" on public.document_requests;
create policy "The coach and athlete of a request" on public.document_requests for select to authenticated
  using (athlete_id = (select auth.uid()) or (coach_id = (select auth.uid()) and is_my_athlete(athlete_id)));

-- 5. The files. No links are handed out: each opening is checked, so access ends the moment sharing stops.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('athlete-documents', 'athlete-documents', false, 10485760, array['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Athletes add their own documents" on storage.objects;
create policy "Athletes add their own documents" on storage.objects for insert to authenticated
  with check (bucket_id = 'athlete-documents' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "Document files follow the document" on storage.objects;
create policy "Document files follow the document" on storage.objects for select to authenticated
  using (bucket_id = 'athlete-documents' and ((storage.foldername(name))[1] = (select auth.uid())::text or public.can_open_document_file(name)));
drop policy if exists "Athletes delete their own document files" on storage.objects;
create policy "Athletes delete their own document files" on storage.objects for delete to authenticated
  using (bucket_id = 'athlete-documents' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- 6. The wording lives here, so what is shown and what is recorded can't drift apart.
create or replace function public.sharing_notices()
returns table (kind text, notice text) language sql immutable as $$
  values
    ('check_ins', 'Your daily check-ins, past and new: how ready you feel, sleep, energy, soreness and stress. This is health information. Your coach uses it to plan and adjust your training. You can stop at any time in Settings, and they lose access straight away.'),
    ('personal_bests', 'All your personal bests, past and new, including ones from outside this coach''s sessions. Your coach uses them to plan your training. You can stop at any time in Settings.'),
    ('goals', 'Your events and goals, as you gave them when you signed up. Your coach uses them to plan your training. You can stop at any time in Settings.'),
    ('keep_check_ins', 'CoachHub keeps your daily check-ins: how ready you feel, sleep, energy, soreness and stress. This is health information, kept so you can see your own history. No coach can see it unless you say yes to that coach. Supabase stores it for us. You can delete one entry, or delete them all and stop, at any time under Progress on your dashboard.'),
    ('keep_answers', 'If you save, CoachHub keeps your answers, the questions and the date, so you can see your own history. Answers about your body, injuries or how you feel are health information. No coach can see them unless you share them. Supabase stores them for us. You can skip any question, and delete your answers at any time under Questionnaires.'),
    ('share_answers', 'If you share, your coach sees these answers, the questions and the date, and uses them to plan and adjust your training. They may include health information. You can stop at any time under Questionnaires, and they lose access straight away.'),
    ('keep_documents', 'If you save, CoachHub keeps this document, its title and date in your private library. Therapy reports, scans and advice about your body are health information. No coach can see it unless you share it. Supabase stores it for us. You can delete it at any time under My documents.'),
    ('share_document', 'If you share, your coach can read and save a copy of this document, and uses it to plan and adjust your training. It may include health information. You can stop at any time under My documents, and they can no longer open it here. We cannot take back a copy they already saved.');
$$;

-- 7. A coach asks. One open request at a time, and not again within 30 days of a no.
create or replace function public.request_document(p_athlete uuid, p_what text, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
begin
  if not is_my_athlete(p_athlete) then
    raise exception 'NOT_CONNECTED';
  end if;
  if exists (select 1 from document_requests where coach_id = me and athlete_id = p_athlete
                and closed_as = 'declined' and closed_at > now() - interval '30 days') then
    raise exception 'ASKED_RECENTLY';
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

/* The athlete says no thanks, or the coach takes it back. */
create or replace function public.close_document_request(p_request uuid)
returns void language sql security definer set search_path = public as $$
  update document_requests set closed_at = now(), closed_as = case when athlete_id = auth.uid() then 'declined' else 'withdrawn' end
   where id = p_request and closed_at is null and auth.uid() in (athlete_id, coach_id);
$$;

-- 8. Share one document with a coach the athlete has accepted, or stop. p_request: the coach's request this answers.
create or replace function public.share_document(p_document uuid, p_coach uuid, p_share boolean, p_notice text, p_request uuid default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
begin
  if not exists (select 1 from athlete_documents where id = p_document and athlete_id = me) then
    raise exception 'NOT_YOURS';
  end if;
  if not p_share then
    update document_shares set stopped_at = now() where document_id = p_document and coach_id = p_coach and stopped_at is null;
    return;
  end if;
  if not exists (select 1 from coach_athletes where coach_id = p_coach and athlete_id = me and status = 'active') then
    raise exception 'NOT_CONNECTED';
  end if;
  perform check_notice('share_document', p_notice);
  update document_requests set closed_at = now(), closed_as = 'shared'
   where id = p_request and athlete_id = me and coach_id = p_coach and closed_at is null;
  insert into document_shares (document_id, athlete_id, coach_id, notice) values (p_document, me, p_coach, p_notice)
  on conflict (document_id, coach_id) where stopped_at is null do nothing;
  if not found then return; end if;
  -- The title stays out of the notice: it would outlive the document
  insert into notifications (user_id, actor_id, type, title, message, action_url)
  select p_coach, me, 'access_answer', display_name || ' shared a document with you', 'They can stop at any time.', '/coach/athletes/' || me
    from profiles where id = me;
end $$;

-- 9. The athlete saves. The file goes up first, under the id given here. With a request and its wording, it is shared in the same step.
create or replace function public.save_document(p_id uuid, p_title text, p_dated date, p_body text, p_file_type text, p_notice text,
                                                p_request uuid default null, p_share_notice text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  file text := case when p_file_type is not null then me || '/' || p_id end;
  asker uuid;
begin
  if not exists (select 1 from profiles where id = me and user_type = 'athlete') then
    raise exception 'ATHLETES_ONLY';
  end if;
  perform check_notice('keep_documents', p_notice);
  if file is not null and not exists (select 1 from storage.objects where bucket_id = 'athlete-documents' and name = file) then
    raise exception 'NO_FILE';
  end if;
  insert into athlete_documents (id, athlete_id, title, dated, body, file_path, file_type, notice)
  values (p_id, me, btrim(p_title), p_dated, nullif(btrim(p_body), ''), file, p_file_type, p_notice);
  if p_share_notice is not null then
    select coach_id into asker from document_requests where id = p_request and athlete_id = me and closed_at is null;
    if not found then
      raise exception 'REQUEST_CLOSED';
    end if;
    perform share_document(p_id, asker, true, p_share_notice, p_request);
  end if;
end $$;

-- 10. Deleting something a coach could see asks them to delete their copies too, former coaches included.
--     The app can't reach a copy someone saved or wrote down, so the least it can do is say so.
create or replace function public.ask_to_delete_copies(p_athlete uuid, p_coaches uuid[], p_what text)
returns void language sql security definer set search_path = public as $$
  insert into notifications (user_id, actor_id, type, title, message)
  select distinct c, p_athlete, 'shared_deleted', p.display_name || ' deleted ' || p_what,
         'Please delete any copies or notes you made of it.'
    from unnest(p_coaches) c, profiles p where p.id = p_athlete;
$$;

create or replace function public.document_deleted()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- When the whole account goes, account_deleted has spoken for all of it
  if not exists (select 1 from profiles where id = old.athlete_id) then return old; end if;
  if exists (select 1 from storage.objects where bucket_id = 'athlete-documents' and name = old.file_path) then
    raise exception 'FILE_LEFT'; -- never say a document is gone while its file is still stored
  end if;
  perform ask_to_delete_copies(old.athlete_id, array(select coach_id from document_shares where document_id = old.id),
                               'a document dated ' || to_char(old.dated, 'FMDD Mon YYYY'));
  update document_shares set stopped_at = now() where document_id = old.id and stopped_at is null;
  return old;
end $$;
create or replace trigger document_deleted before delete on public.athlete_documents
  for each row execute function public.document_deleted();

create or replace function public.close_answer_shares()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from profiles where id = old.athlete_id) then return old; end if;
  perform ask_to_delete_copies(old.athlete_id, array(select coach_id from questionnaire_shares where answer_id = old.id),
                               'their answers to "' || old.title || '" from ' || to_char(old.answered_on, 'FMDD Mon YYYY'));
  update questionnaire_shares set stopped_at = now() where answer_id = old.id and stopped_at is null;
  return old;
end $$;

-- One notice for a whole delete, however many check-ins went. Only coaches who could see one of them while it was shared.
create or replace function public.check_ins_deleted()
returns trigger language plpgsql security definer set search_path = public as $$
declare r record;
begin
  for r in
    select g.athlete_id, s.coach_id, count(distinct g.id) n, min(g.log_date) first_day, max(g.log_date) last_day
      from gone g
      join profiles p on p.id = g.athlete_id
      join data_shares s on s.athlete_id = g.athlete_id and s.kind = 'check_ins' and s.answered_at is not null
                        and s.status in ('approved', 'stopped', 'ended') and coalesce(s.closed_at, now()) >= g.created_at
     group by 1, 2
  loop
    perform ask_to_delete_copies(r.athlete_id, array[r.coach_id],
      case when r.n = 1 then 'a check-in from ' || to_char(r.first_day, 'FMDD Mon YYYY')
           else r.n || ' check-ins from ' || to_char(r.first_day, 'FMDD Mon YYYY') || ' to ' || to_char(r.last_day, 'FMDD Mon YYYY') end);
  end loop;
  return null;
end $$;
create or replace trigger check_ins_deleted after delete on public.readiness_logs
  referencing old table as gone for each statement execute function public.check_ins_deleted();

create or replace function public.account_deleted()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into notifications (user_id, type, title, message)
  select coach_id, 'shared_deleted', old.display_name || ' deleted their account',
         'Please delete any copies or notes of what they shared.'
    from (select coach_id from document_shares where athlete_id = old.id
          union select coach_id from questionnaire_shares where athlete_id = old.id
          union select coach_id from data_shares where athlete_id = old.id and answered_at is not null
                                                   and status in ('approved', 'stopped', 'ended')) c;
  return old;
end $$;
create or replace trigger account_deleted before delete on public.profiles
  for each row execute function public.account_deleted();

-- 11. When coaching ends, so do requests and shared documents.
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
  delete from plan_athletes pa using plans p
   where p.id = pa.plan_id and p.coach_id = old.coach_id and pa.athlete_id = old.athlete_id;
  delete from group_members gm using groups g
   where g.id = gm.group_id and g.coach_id = old.coach_id and gm.athlete_id = old.athlete_id;
  return null;
end $$;

drop policy if exists "Only CoachHub sends its own notices" on public.notifications;
create policy "Only CoachHub sends its own notices" on public.notifications as restrictive for insert to anon, authenticated
  with check (type not in ('moderation', 'new_report', 'app_error', 'access_request', 'access_answer', 'questionnaire', 'questionnaire_answer', 'shared_deleted'));

do $$ declare f text; begin
  foreach f in array array['document_shared_with_me(uuid)', 'can_open_document_file(text)', 'request_document(uuid, text, text)',
    'close_document_request(uuid)', 'share_document(uuid, uuid, boolean, text, uuid)',
    'save_document(uuid, text, date, text, text, text, uuid, text)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
-- Called only by the triggers above
revoke all on function public.ask_to_delete_copies(uuid, uuid[], text) from public, anon, authenticated;

commit;
