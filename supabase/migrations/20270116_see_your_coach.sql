-- An athlete can read the profile of a coach they have accepted, also when that profile is private.
-- Coaches could already see their athletes; the other way round was missing, so sharing, questionnaire and
-- document pages had no name to show and failed. Posts keep their own rules, and access ends with the coaching.
drop policy if exists "Athletes can view their coaches profiles" on public.profiles;
create policy "Athletes can view their coaches profiles" on public.profiles for select to authenticated
  using (exists (select 1 from public.coach_athletes ca
                  where ca.coach_id = profiles.id and ca.athlete_id = (select auth.uid()) and ca.status = 'active'));
