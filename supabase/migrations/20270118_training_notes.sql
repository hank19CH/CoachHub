-- ════════════════════════════════════════════════════════════════════
-- Training notes: written by the athlete or by a coach they have accepted, kept in the athlete's library.
--   * The athlete sees every note about them. There are no hidden coach notes.
--   * A coach reads a note only through an open share, their own notes included, so a former coach reads none.
--   * An athlete's own note is private until they share it, one coach at a time. They can also share one coach's note with another.
--   * Nothing is edited. The coach who wrote a note can take it back for 24 hours; after that only the athlete deletes it.
-- Follows the pattern of 20270115_athlete_documents. Idempotent.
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

-- The record of who could read what. Rows are closed, never reused, and outlive the note.
create table if not exists public.note_shares (
  id         uuid primary key default gen_random_uuid(),
  note_id    uuid references public.training_notes(id) on delete set null,
  athlete_id uuid not null references public.profiles(id) on delete cascade,
  coach_id   uuid not null references public.profiles(id) on delete cascade,
  notice     text, -- null: the coach wrote the note, so the athlete was not asked
  shared_at  timestamptz not null default now(),
  stopped_at timestamptz
);
create unique index if not exists note_shares_one_open on public.note_shares (note_id, coach_id) where stopped_at is null;
create index if not exists note_shares_coach on public.note_shares (coach_id, athlete_id);

create or replace function public.note_shared_with_me(p_note uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from note_shares s
                  where s.note_id = p_note and s.coach_id = auth.uid() and s.stopped_at is null and is_my_athlete(s.athlete_id));
$$;

-- Who reads and deletes what. Writing and sharing go through the functions below.
alter table public.training_notes enable row level security;
alter table public.note_shares enable row level security;
revoke all on public.training_notes, public.note_shares from anon, authenticated;
grant select, delete on public.training_notes to authenticated;
grant select on public.note_shares to authenticated;

drop policy if exists "Athletes read their notes, coaches when shared" on public.training_notes;
create policy "Athletes read their notes, coaches when shared" on public.training_notes for select to authenticated
  using (athlete_id = (select auth.uid()) or note_shared_with_me(id));
drop policy if exists "Athletes delete their notes, the writer for a day" on public.training_notes;
create policy "Athletes delete their notes, the writer for a day" on public.training_notes for delete to authenticated
  using (athlete_id = (select auth.uid())
         or (author_id = (select auth.uid()) and created_at > now() - interval '24 hours' and note_shared_with_me(id)));
-- A coach isn't shown which other coaches a note went to
drop policy if exists "Athletes read their note record" on public.note_shares;
create policy "Athletes read their note record" on public.note_shares for select to authenticated
  using (athlete_id = (select auth.uid()));

-- The wording shown before each yes: everything from 20270115 plus the two for notes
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
    ('share_document', 'If you share, your coach can read and save a copy of this document, and uses it to plan and adjust your training. It may include health information. You can stop at any time under My documents, and they can no longer open it here. We cannot take back a copy they already saved.'),
    ('keep_note', 'If you save, CoachHub keeps this note and its date in your training notes. If you write about injuries, pain or how you feel, that is health information. No coach can see it unless you share it. Supabase stores it for us. You can delete it at any time under Training notes.'),
    ('share_note', 'If you share, your coach can read this note, its date and who wrote it, and uses it to plan and adjust your training. It may include health information. You can stop at any time under Training notes, and they can no longer open it here. We cannot take back what they already read or copied.');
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
  insert into note_shares (note_id, athlete_id, coach_id) values (note, p_athlete, me);
  -- The text stays out of the notice: it would outlive the note
  insert into notifications (user_id, actor_id, type, title, message, action_url)
  select p_athlete, me, 'training_note', display_name || ' wrote you a training note', 'It is in your training notes.', '/notes'
    from profiles where id = me;
  return note;
end $$;

create or replace function public.share_note(p_note uuid, p_coach uuid, p_share boolean, p_notice text)
returns void language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if not exists (select 1 from training_notes where id = p_note and athlete_id = me) then
    raise exception 'NOT_YOURS';
  end if;
  if not p_share then
    -- A coach keeps the notes they wrote while they coach. The athlete can still delete them.
    if exists (select 1 from note_shares where note_id = p_note and coach_id = p_coach and stopped_at is null and notice is null) then
      raise exception 'THEIR_NOTE';
    end if;
    update note_shares set stopped_at = now() where note_id = p_note and coach_id = p_coach and stopped_at is null;
    return;
  end if;
  if not exists (select 1 from coach_athletes where coach_id = p_coach and athlete_id = me and status = 'active') then
    raise exception 'NOT_CONNECTED';
  end if;
  perform check_notice('share_note', p_notice);
  insert into note_shares (note_id, athlete_id, coach_id, notice) values (p_note, me, p_coach, p_notice)
  on conflict (note_id, coach_id) where stopped_at is null do nothing;
  if not found then return; end if;
  insert into notifications (user_id, actor_id, type, title, message, action_url)
  select p_coach, me, 'access_answer', display_name || ' shared a training note with you', 'They can stop at any time.', '/coach/athletes/' || me
    from profiles where id = me;
end $$;

-- Everyone else who could read a deleted note is told, former coaches included
create or replace function public.note_deleted()
returns trigger language plpgsql security definer set search_path = public as $$
declare day text := to_char(old.created_at, 'FMDD Mon YYYY');
begin
  -- When the whole account goes, account_deleted has spoken for all of it
  if not exists (select 1 from profiles where id = old.athlete_id) then return old; end if;
  if auth.uid() = old.author_id and old.author_id <> old.athlete_id then
    -- Taken back by the coach who wrote it
    insert into notifications (user_id, actor_id, type, title, message)
    select r.id, old.author_id, 'shared_deleted', w.display_name || ' took back a training note from ' || day,
           case when r.id = old.athlete_id then 'It is no longer in your training notes.'
                else 'It was about ' || a.display_name || '. Please delete any copies or notes you made of it.' end
      from (select old.athlete_id id union select coach_id from note_shares where note_id = old.id and coach_id <> old.author_id) r,
           profiles w, profiles a
     where w.id = old.author_id and a.id = old.athlete_id;
  else
    perform ask_to_delete_copies(old.athlete_id, array(select coach_id from note_shares where note_id = old.id), 'a training note from ' || day);
  end if;
  update note_shares set stopped_at = now() where note_id = old.id and stopped_at is null;
  return old;
end $$;
create or replace trigger note_deleted before delete on public.training_notes
  for each row execute function public.note_deleted();

-- The next three are as in 20270115, plus notes
create or replace function public.account_deleted()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into notifications (user_id, type, title, message)
  select coach_id, 'shared_deleted', old.display_name || ' deleted their account',
         'Please delete any copies or notes of what they shared.'
    from (select coach_id from document_shares where athlete_id = old.id
          union select coach_id from note_shares where athlete_id = old.id
          union select coach_id from questionnaire_shares where athlete_id = old.id
          union select coach_id from data_shares where athlete_id = old.id and answered_at is not null
                                                   and status in ('approved', 'stopped', 'ended')) c;
  return old;
end $$;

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
  update note_shares set stopped_at = now()
   where athlete_id = old.athlete_id and coach_id = old.coach_id and stopped_at is null;
  delete from plan_athletes pa using plans p
   where p.id = pa.plan_id and p.coach_id = old.coach_id and pa.athlete_id = old.athlete_id;
  delete from group_members gm using groups g
   where g.id = gm.group_id and g.coach_id = old.coach_id and gm.athlete_id = old.athlete_id;
  return null;
end $$;

drop policy if exists "Only CoachHub sends its own notices" on public.notifications;
create policy "Only CoachHub sends its own notices" on public.notifications as restrictive for insert to anon, authenticated
  with check (type not in ('moderation', 'new_report', 'app_error', 'access_request', 'access_answer', 'questionnaire', 'questionnaire_answer', 'shared_deleted', 'training_note'));

do $$ declare f text; begin
  foreach f in array array['note_shared_with_me(uuid)', 'write_note(uuid, text, text)', 'share_note(uuid, uuid, boolean, text)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

commit;
