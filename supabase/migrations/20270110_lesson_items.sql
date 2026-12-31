-- ════════════════════════════════════════════════════════════════════
-- Video and lesson items in a session (Sprint 21, part 1). Idempotent.
--   A lesson is a row in exercises, like a section header, so publishing, copying, selling and
--   access rules already cover it: name = title, video_url = link, description = text.
--   Ticking it off saves an ordinary exercise_results row.
--
-- Requires: 20270107_social_round_2.sql
-- ════════════════════════════════════════════════════════════════════

begin;

alter table public.exercises add column if not exists is_lesson boolean not null default false;

-- As in 20270107, but a coach's lessons never appear on a workout an athlete shares
create or replace function public.build_workout_card(completion uuid)
returns jsonb
language sql stable security definer set search_path = public
as $$
  with c as (
    select wc.*, w.name as workout_name,
           '{"show_duration":true,"show_rpe":true,"show_workout_name":true,"show_exercise_details":true,"highlight_pbs_only":false}'::jsonb
             || coalesce(wc.share_settings, '{}') as settings
      from workout_completions wc
      left join workout_assignments a on a.id = wc.assignment_id
      left join workouts w on w.id = a.workout_id
     where wc.id = completion
  ), shown as (
    select e.*, coalesce(r.is_pb, false) as is_pb
      from c
      join exercise_results r on r.completion_id = c.id
      join exercises e on e.id = r.exercise_id and not e.is_lesson
     where (coalesce(cardinality(c.shared_exercise_ids), 0) = 0 or e.id = any (c.shared_exercise_ids))
       and (not (c.settings->>'highlight_pbs_only')::boolean or coalesce(r.is_pb, false))
  )
  select jsonb_build_object(
    'workoutName', case when (settings->>'show_workout_name')::boolean then coalesce(workout_name, 'Workout') else 'Workout' end,
    'duration', case when (settings->>'show_duration')::boolean then duration_minutes end,
    'overallRpe', case when (settings->>'show_rpe')::boolean then overall_rpe end,
    'completedAt', completed_at,
    'shareSettings', settings,
    'pbCount', (select count(*) from shown where is_pb),
    'exercises', case when (settings->>'show_exercise_details')::boolean then
      (select coalesce(jsonb_agg(jsonb_build_object(
          'name', name, 'sets', sets, 'reps', reps, 'weight', weight_kg,
          'duration', duration_seconds, 'distance', distance_meters, 'isPb', is_pb) order by order_index), '[]')
         from shown)
      else '[]'::jsonb end
  ) from c;
$$;
revoke execute on function public.build_workout_card(uuid) from public, anon, authenticated;

commit;
