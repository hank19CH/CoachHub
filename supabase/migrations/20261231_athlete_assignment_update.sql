-- ════════════════════════════════════════════════════════════════════
-- Let athletes finish and move their own sessions. Idempotent.
-- Without this, live RLS silently ignores the athlete's update: the session saves but
-- stays "pending", and moving it to another day fails.
-- ════════════════════════════════════════════════════════════════════

begin;

drop policy if exists "Athletes can update own assignments" on public.workout_assignments;
create policy "Athletes can update own assignments"
  on public.workout_assignments for update to authenticated
  using (athlete_id = auth.uid())
  with check (athlete_id = auth.uid());

-- RLS can't limit columns. An athlete who could change workout_id would gain read access to any
-- coach's workout, so athletes may only change the status and the day.
create or replace function public.guard_athlete_assignment_update()
returns trigger language plpgsql set search_path = public as $$
begin
  if auth.uid() = old.athlete_id and auth.uid() <> old.coach_id
     and (to_jsonb(new) - 'status' - 'assigned_date') is distinct from (to_jsonb(old) - 'status' - 'assigned_date')
  then
    raise exception 'Athletes can only change the status or day of a session' using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists guard_athlete_assignment_update on public.workout_assignments;
create trigger guard_athlete_assignment_update
  before update on public.workout_assignments
  for each row execute function public.guard_athlete_assignment_update();

commit;
