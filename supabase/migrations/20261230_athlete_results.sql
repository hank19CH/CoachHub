-- ════════════════════════════════════════════════════════════════════
-- Athlete results: sprint times, per-set logging, personal bests, safe republishing
-- Additive + idempotent. Safe to re-run. Apply BEFORE deploying the app version that uses it.
-- ════════════════════════════════════════════════════════════════════

begin;

-- 1. Sprint times need hundredths (4.52 s); these were whole seconds.
alter table public.exercise_results alter column duration_seconds type numeric;
alter table public.exercises        alter column target_time_seconds type numeric;

-- 2. What the athlete did, one entry per rep or set:
--    [{ "set": 1, "rep": 1, "seconds": 4.52 }] or [{ "set": 1, "reps": "10", "weight_kg": 40 }]
--    The existing columns keep the summary (best time, heaviest weight).
alter table public.exercise_results add column if not exists set_results jsonb not null default '[]'::jsonb;

-- 3. Which plan session an assignment came from, so publishing a week again updates it
--    instead of giving the athlete the session twice. plan_date is the day the plan put it on
--    (assigned_date is the day it will be done; the athlete can move it).
alter table public.workout_assignments
  add column if not exists plan_session_id uuid references public.plan_sessions(id) on delete set null,
  add column if not exists plan_date date;
create unique index if not exists uq_assignment_athlete_plan_session
  on public.workout_assignments (athlete_id, plan_session_id);

commit;
