-- ════════════════════════════════════════════════════════════════════
-- Stats a person chooses to show on their profile. Idempotent.
--   profiles.shown_stats holds the chosen keys, in order. Empty (the default) shows nothing.
--     sessions                 finished sessions
--     athletes                 athletes coached now
--     best:<exercise>|<type>   one personal best
--   get_profile_stats returns the values of those keys only, to people who may see the profile.
--   personal_bests and workout_completions themselves stay private to the athlete and their coaches.
--
-- Requires: 20270104_report_and_block.sql (can_see_post)
-- ════════════════════════════════════════════════════════════════════

begin;

alter table public.profiles add column if not exists shown_stats text[] not null default '{}';
alter table public.profiles drop constraint if exists profiles_shown_stats_check;
alter table public.profiles add constraint profiles_shown_stats_check
  check (cardinality(shown_stats) <= 6 and array_position(shown_stats, null) is null);

create or replace function public.get_profile_stats(account uuid)
returns table (key text, name text, pb_type text, value numeric, self_reported boolean)
language sql stable security definer set search_path = public
as $$
  with chosen as (
    select s.key, s.place
      from profiles p, unnest(p.shown_stats) with ordinality as s(key, place)
     where p.id = account
       and auth.uid() is not null
       and can_see_post(account, 'public') -- the same people who can see a public post of theirs
  )
  select stat.key, stat.name, stat.pb_type, stat.value, stat.self_reported
    from (
      select c.place, c.key, null::text as name, null::text as pb_type,
             (select count(*) from workout_completions w where w.athlete_id = account)::numeric as value,
             false as self_reported
        from chosen c where c.key = 'sessions'
      union all
      select c.place, c.key, null, null,
             (select count(*) from coach_athletes a where a.coach_id = account and a.status = 'active')::numeric, false
        from chosen c where c.key = 'athletes'
      union all
      select c.place, c.key, b.exercise_name, b.pb_type::text, b.value, b.source = 'self_reported'
        from chosen c
        join personal_bests b on b.athlete_id = account
         and c.key = 'best:' || b.exercise_name || '|' || b.pb_type::text
    ) stat
   order by stat.place;
$$;
revoke execute on function public.get_profile_stats(uuid) from public, anon;
grant execute on function public.get_profile_stats(uuid) to authenticated;

commit;
