-- ════════════════════════════════════════════════════════════════════
-- Coach notebook: a coach's own notes on planning and training theory.
--   * Only the coach who wrote a note can open it. It has no link to any athlete, so it stays when athletes leave.
--   * Notes about an athlete belong in training_notes (20270118), where the athlete sees them. The screens say so.
-- Idempotent.
-- ════════════════════════════════════════════════════════════════════

begin;

create table if not exists public.coach_notebook (
  id         uuid primary key default gen_random_uuid(),
  coach_id   uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  title      text not null check (char_length(btrim(title)) between 1 and 120),
  body       text not null default '' check (char_length(body) <= 50000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists coach_notebook_coach on public.coach_notebook (coach_id, updated_at desc);

create or replace trigger coach_notebook_updated before update on public.coach_notebook
  for each row execute function public.update_updated_at_column();

alter table public.coach_notebook enable row level security;
revoke all on public.coach_notebook from anon, authenticated;
grant select, delete, insert (title, body), update (title, body) on public.coach_notebook to authenticated;

drop policy if exists "Coaches read their own notebook" on public.coach_notebook;
create policy "Coaches read their own notebook" on public.coach_notebook for select to authenticated
  using (coach_id = (select auth.uid()));
drop policy if exists "Coaches add to their own notebook" on public.coach_notebook;
create policy "Coaches add to their own notebook" on public.coach_notebook for insert to authenticated
  with check (coach_id = (select auth.uid())
              and exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.user_type = 'coach'));
drop policy if exists "Coaches change their own notebook" on public.coach_notebook;
create policy "Coaches change their own notebook" on public.coach_notebook for update to authenticated
  using (coach_id = (select auth.uid())) with check (coach_id = (select auth.uid()));
drop policy if exists "Coaches delete from their own notebook" on public.coach_notebook;
create policy "Coaches delete from their own notebook" on public.coach_notebook for delete to authenticated
  using (coach_id = (select auth.uid()));

commit;
