-- ════════════════════════════════════════════════════════════════════
-- Training notes: written by the athlete or by a coach they have accepted, kept in the athlete's library.
--   * The athlete sees every note about them. There are no hidden coach notes.
--   * A coach always reads the notes they wrote, while they coach the athlete. A former coach reads none.
--   * Everything else is one switch per coach, off until the athlete says yes: data_shares, kind 'notes', as in 20270112.
--     It covers all their notes, past and new, the ones other coaches wrote included.
--   * Nothing is edited. The coach who wrote a note can take it back for 24 hours; after that only the athlete deletes it.
-- Idempotent.
-- ════════════════════════════════════════════════════════════════════

begin;

create table if not exists public.training_notes (
  id         uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references public.profiles(id) on delete cascade,
  author_id  uuid references public.profiles(id) on delete set null, -- null: a coach who closed their account
  body       text not null check (char_length(btrim(body)) between 1 and 5000),
  notice     text, -- the wording the athlete agreed to when saving their own note
  created_at timestamptz not null default now(),
  check (author_id is distinct from athlete_id or notice is not null)
);
create index if not exists training_notes_athlete on public.training_notes (athlete_id, created_at desc);

alter table public.data_shares drop constraint if exists data_shares_kind_check;
alter table public.data_shares add constraint data_shares_kind_check check (kind in ('check_ins', 'personal_bests', 'goals', 'notes'));

-- Who reads and deletes what. Writing goes through write_note below.
alter table public.training_notes enable row level security;
revoke all on public.training_notes from anon, authenticated;
grant select, delete on public.training_notes to authenticated;

drop policy if exists "Athletes read their notes, coaches their own or when shared" on public.training_notes;
create policy "Athletes read their notes, coaches their own or when shared" on public.training_notes for select to authenticated
  using (athlete_id = (select auth.uid())
         or (author_id = (select auth.uid()) and is_my_athlete(athlete_id))
         or is_shared_with_me(athlete_id, 'notes'));
drop policy if exists "Athletes delete their notes, the writer for a day" on public.training_notes;
create policy "Athletes delete their notes, the writer for a day" on public.training_notes for delete to authenticated
  using (athlete_id = (select auth.uid())
         or (author_id = (select auth.uid()) and created_at > now() - interval '24 hours' and is_my_athlete(athlete_id)));

-- The wording shown before each yes: everything from 20270115 plus the two for notes
create or replace function public.sharing_notices()
returns table (kind text, notice text) language sql immutable as $$
  values
    ('check_ins', 'Your daily check-ins, past and new: how ready you feel, sleep, energy, soreness and stress. This is health information. Your coach uses it to plan and adjust your training. You can stop at any time in Settings, and they lose access straight away.'),
    ('personal_bests', 'All your personal bests, past and new, including ones from outside this coach''s sessions. Your coach uses them to plan your training. You can stop at any time in Settings.'),
    ('goals', 'Your events and goals, as you gave them when you signed up. Your coach uses them to plan your training. You can stop at any time in Settings.'),
    ('notes', 'All your training notes, past and new: the ones you write and the ones your other coaches write about you, with the date and who wrote them. They may include health information. Your coach uses them to plan and adjust your training. You can stop at any time under Training notes or in Settings, and they can no longer open them here. We cannot take back what they already read or copied.'),
    ('keep_check_ins', 'CoachHub keeps your daily check-ins: how ready you feel, sleep, energy, soreness and stress. This is health information, kept so you can see your own history. No coach can see it unless you say yes to that coach. Supabase stores it for us. You can delete one entry, or delete them all and stop, at any time under Progress on your dashboard.'),
    ('keep_answers', 'If you save, CoachHub keeps your answers, the questions and the date, so you can see your own history. Answers about your body, injuries or how you feel are health information. No coach can see them unless you share them. Supabase stores them for us. You can skip any question, and delete your answers at any time under Questionnaires.'),
    ('share_answers', 'If you share, your coach sees these answers, the questions and the date, and uses them to plan and adjust your training. They may include health information. You can stop at any time under Questionnaires, and they lose access straight away.'),
    ('keep_documents', 'If you save, CoachHub keeps this document, its title and date in your private library. Therapy reports, scans and advice about your body are health information. No coach can see it unless you share it. Supabase stores it for us. You can delete it at any time under My documents.'),
    ('share_document', 'If you share, your coach can read and save a copy of this document, and uses it to plan and adjust your training. It may include health information. You can stop at any time under My documents, and they can no longer open it here. We cannot take back a copy they already saved.'),
    ('keep_note', 'If you save, CoachHub keeps this note and its date in your training notes. If you write about injuries, pain or how you feel, that is health information. No coach can see it unless you share your training notes with them. Supabase stores it for us. You can delete it at any time under Training notes.');
$$;

-- p_notice: only for an athlete's own note
create or replace function public.write_note(p_athlete uuid, p_body text, p_notice text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  note uuid;
begin
  if p_athlete = me then
    if not exists (select 1 from profiles where id = me and user_type = 'athlete') then
      raise exception 'ATHLETES_ONLY';
    end if;
    perform check_notice('keep_note', p_notice);
    insert into training_notes (athlete_id, author_id, body, notice) values (me, me, btrim(p_body), p_notice) returning id into note;
    return note;
  end if;
  if is_my_athlete(p_athlete) is not true then
    raise exception 'NOT_CONNECTED';
  end if;
  insert into training_notes (athlete_id, author_id, body) values (p_athlete, me, btrim(p_body)) returning id into note;
  -- The text stays out of the notice: it would outlive the note
  insert into notifications (user_id, actor_id, type, title, message, action_url)
  select p_athlete, me, 'training_note', display_name || ' wrote you a training note', 'It is in your training notes.', '/notes'
    from profiles where id = me;
  return note;
end $$;

-- Asking for notes and switching them on or off: as in 20270117 and 20270112, plus the new kind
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
         || case p_kind when 'check_ins' then 'check-ins' when 'personal_bests' then 'personal bests' when 'notes' then 'training notes' else 'goals' end,
         'Nothing is shared unless you say yes.', '/settings/sharing'
    from profiles where id = me;
end $$;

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
         || case p_kind when 'check_ins' then 'check-ins' when 'personal_bests' then 'personal bests' when 'notes' then 'training notes' else 'goals' end || ' with you',
         'They can stop at any time.', '/coach/athletes/' || me
    from profiles where id = me;
end $$;

-- Everyone else who could read a deleted note is told, former coaches included
create or replace function public.note_deleted()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  day text := to_char(old.created_at, 'FMDD Mon YYYY');
  -- The coach who wrote it, and coaches the athlete's notes were shared with while it existed
  readers uuid[] := array(select old.author_id where old.author_id <> old.athlete_id
                          union select coach_id from data_shares
                                 where athlete_id = old.athlete_id and kind = 'notes' and answered_at is not null
                                   and status in ('approved', 'stopped', 'ended') and coalesce(closed_at, now()) >= old.created_at);
begin
  -- When the whole account goes, account_deleted has spoken for all of it
  if not exists (select 1 from profiles where id = old.athlete_id) then return old; end if;
  if auth.uid() = old.author_id and old.author_id <> old.athlete_id then
    -- Taken back by the coach who wrote it
    insert into notifications (user_id, actor_id, type, title, message)
    select r.id, old.author_id, 'shared_deleted', w.display_name || ' took back a training note from ' || day,
           case when r.id = old.athlete_id then 'It is no longer in your training notes.'
                else 'It was about ' || a.display_name || '. Please delete any copies or notes you made of it.' end
      from unnest(old.athlete_id || array_remove(readers, old.author_id)) r(id),
           profiles w, profiles a
     where w.id = old.author_id and a.id = old.athlete_id;
  else
    perform ask_to_delete_copies(old.athlete_id, readers, 'a training note from ' || day);
  end if;
  return old;
end $$;
create or replace trigger note_deleted before delete on public.training_notes
  for each row execute function public.note_deleted();

-- The next two are as in 20270115, plus notes
create or replace function public.account_deleted()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into notifications (user_id, type, title, message)
  select coach_id, 'shared_deleted', old.display_name || ' deleted their account',
         'Please delete any copies or notes of what they shared.'
    from (select coach_id from document_shares where athlete_id = old.id
          union select author_id from training_notes where athlete_id = old.id and author_id <> old.id
          union select coach_id from questionnaire_shares where athlete_id = old.id
          union select coach_id from data_shares where athlete_id = old.id and answered_at is not null
                                                   and status in ('approved', 'stopped', 'ended')) c;
  return old;
end $$;

drop policy if exists "Only CoachHub sends its own notices" on public.notifications;
create policy "Only CoachHub sends its own notices" on public.notifications as restrictive for insert to anon, authenticated
  with check (type not in ('moderation', 'new_report', 'app_error', 'access_request', 'access_answer', 'questionnaire', 'questionnaire_answer', 'shared_deleted', 'training_note'));

revoke all on function public.write_note(uuid, text, text) from public, anon;
grant execute on function public.write_note(uuid, text, text) to authenticated;

commit;
