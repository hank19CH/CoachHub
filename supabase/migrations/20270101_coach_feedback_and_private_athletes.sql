-- ════════════════════════════════════════════════════════════════════
-- Coach feedback on finished sessions, and coaches seeing their private athletes. Idempotent.
-- ════════════════════════════════════════════════════════════════════

begin;

-- 1. Coaches can give feedback on sessions they assigned (they could only read them before).
drop policy if exists "Coaches can give feedback on completions" on public.workout_completions;
create policy "Coaches can give feedback on completions"
  on public.workout_completions for update to authenticated
  using (exists (
    select 1 from public.workout_assignments wa
    where wa.id = workout_completions.assignment_id and wa.coach_id = auth.uid()
  ))
  with check (exists (
    select 1 from public.workout_assignments wa
    where wa.id = workout_completions.assignment_id and wa.coach_id = auth.uid()
  ));

-- RLS can't limit columns: anyone but the athlete may only change the feedback, not the results.
create or replace function public.guard_completion_feedback_update()
returns trigger language plpgsql set search_path = public as $$
begin
  if auth.uid() <> old.athlete_id
     and (to_jsonb(new) - 'coach_feedback' - 'feedback_at') is distinct from (to_jsonb(old) - 'coach_feedback' - 'feedback_at')
  then
    raise exception 'Coaches can only change the feedback on a session' using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists guard_completion_feedback_update on public.workout_completions;
create trigger guard_completion_feedback_update
  before update on public.workout_completions
  for each row execute function public.guard_completion_feedback_update();

-- 2. An active coach can see an athlete's profile even when it is private.
drop policy if exists "Coaches can view their athletes profiles" on public.profiles;
create policy "Coaches can view their athletes profiles"
  on public.profiles for select to authenticated
  using (exists (
    select 1 from public.coach_athletes ca
    where ca.athlete_id = profiles.id and ca.coach_id = auth.uid() and ca.status = 'active'
  ));

-- 3. Rule 2 trusts active links, so only the athlete may make one (by accepting an invite).
--    Before this, any user could link themselves as "active" coach of anyone.
drop policy if exists "Coaches can invite athletes" on public.coach_athletes;
create policy "Coaches can invite athletes"
  on public.coach_athletes for insert
  with check (coach_id = auth.uid() and status = 'pending');

drop policy if exists "Coaches can update relationships" on public.coach_athletes;
create policy "Coaches can update relationships"
  on public.coach_athletes for update
  using (coach_id = auth.uid())
  with check (coach_id = auth.uid() and status <> 'active');

commit;
