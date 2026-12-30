-- ════════════════════════════════════════════════════════════════════
-- Athletes can leave a coach, anyone can delete their account, and publishing a week sends one
-- notification instead of one per session. Idempotent.
-- ════════════════════════════════════════════════════════════════════

begin;

-- 1. An athlete's finished training is theirs: it outlives the coach's account.
--    Before this, deleting a coach would have cascaded through workouts and assignments into every
--    athlete's results.
alter table public.workouts            alter column coach_id drop not null;
alter table public.workout_assignments alter column coach_id drop not null;
alter table public.workouts            drop constraint if exists workouts_coach_id_fkey;
alter table public.workouts            add  constraint workouts_coach_id_fkey
  foreign key (coach_id) references public.profiles(id) on delete set null;
alter table public.workout_assignments drop constraint if exists workout_assignments_coach_id_fkey;
alter table public.workout_assignments add  constraint workout_assignments_coach_id_fkey
  foreign key (coach_id) references public.profiles(id) on delete set null;

-- coach_id can now be empty, so the guard on what athletes may change has to compare it as such.
create or replace function public.guard_athlete_assignment_update()
returns trigger language plpgsql set search_path = public as $$
begin
  if auth.uid() = old.athlete_id and auth.uid() is distinct from old.coach_id
     and (to_jsonb(new) - 'status' - 'assigned_date') is distinct from (to_jsonb(old) - 'status' - 'assigned_date')
  then
    raise exception 'Athletes can only change the status or day of a session' using errcode = '42501';
  end if;
  return new;
end $$;

-- 2. Leave a coach. Finished sessions stay; unfinished ones from this coach go.
create or replace function public.leave_coach(p_coach_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
begin
  update coach_athletes set status = 'inactive', ended_at = now()
   where athlete_id = me and coach_id = p_coach_id and status = 'active';
  if not found then
    raise exception 'NOT_CONNECTED';
  end if;

  delete from workout_assignments where athlete_id = me and coach_id = p_coach_id and status = 'pending';
  delete from plan_athletes pa using plans p
   where p.id = pa.plan_id and p.coach_id = p_coach_id and pa.athlete_id = me;
  delete from group_members gm using groups g
   where g.id = gm.group_id and g.coach_id = p_coach_id and gm.athlete_id = me;

  insert into notifications (user_id, actor_id, type, title, message, action_url)
  select p_coach_id, me, 'athlete_left', display_name || ' has left your roster',
         'You no longer have access to their training.', '/coach/athletes'
    from profiles where id = me;
end $$;

-- A coach reads results through the sessions they assigned, which outlives the connection: stop that.
--    (exercise_results and session_feedback follow what can be seen here.)
create or replace function public.coach_link_ended(p_coach_id uuid, p_athlete_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from coach_athletes
                  where coach_id = p_coach_id and athlete_id = p_athlete_id and status = 'inactive');
$$;
revoke all on function public.coach_link_ended(uuid, uuid) from public, anon;
grant execute on function public.coach_link_ended(uuid, uuid) to authenticated;

drop policy if exists "Former coaches lose access" on public.workout_completions;
create policy "Former coaches lose access" on public.workout_completions as restrictive for all to authenticated
  using (athlete_id = (select auth.uid())
         or not coach_link_ended((select auth.uid()), athlete_id)
         or completion_is_shared_in_post(id, (select auth.uid())));

-- An athlete who left (or was removed) can come back with a new invite.
drop policy if exists "Athletes can rejoin a coach" on public.coach_athletes;
create policy "Athletes can rejoin a coach" on public.coach_athletes for update to authenticated
  using (athlete_id = (select auth.uid()) and status <> 'active')
  with check (athlete_id = (select auth.uid()));

-- 3. Delete the caller's own account. Everything that belongs to them goes with it through the
--    foreign keys; the app removes their uploaded files first (files can't be removed from SQL).
-- Asked on its own before any file is removed, and again inside the delete.
create or replace function public.check_can_delete_account()
returns void language plpgsql stable security definer set search_path = public as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'NOT_SIGNED_IN';
  end if;
  -- Stripe would keep charging a subscription nobody can reach any more
  if exists (select 1 from coach_profiles
              where id = me and stripe_subscription_id is not null
                and subscription_status in ('active', 'trialing', 'past_due'))
     or exists (select 1 from store_orders
              where me in (buyer_id, coach_id) and stripe_subscription_id is not null
                and status in ('active', 'past_due'))
  then
    raise exception 'SUBSCRIPTION_ACTIVE';
  end if;
end $$;

create or replace function public.delete_my_account()
returns void language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
begin
  perform check_can_delete_account();

  insert into notifications (user_id, type, title, message, action_url)
  select ca.athlete_id, 'coach_left', p.display_name || ' has closed their account',
         'Sessions you had not done are off your schedule. Everything you finished is still yours.', '/athlete/dashboard'
    from coach_athletes ca join profiles p on p.id = me
   where ca.coach_id = me and ca.status = 'active';

  delete from workout_assignments where coach_id = me and status = 'pending';
  -- Workouts nobody has done are the coach's own work; the ones athletes finished are kept for them
  delete from workouts w where w.coach_id = me
     and not exists (select 1 from workout_assignments a where a.workout_id = w.id);

  -- Cut what is kept loose from the plans first: the two would otherwise trip over each other's delete rules
  update workouts set plan_id = null, block_week_id = null, program_week_id = null where coach_id = me;
  update workout_assignments set plan_id = null, block_week_id = null, plan_session_id = null where coach_id = me;
  delete from plans where coach_id = me;
  delete from programs where coach_id = me;

  -- These links have no delete rule of their own
  delete from group_members where athlete_id = me;
  delete from groups where coach_id = me;
  delete from teams where coach_id = me;
  update project_docs set updated_by = null where updated_by = me;

  delete from auth.users where id = me;
end $$;

revoke all on function public.leave_coach(uuid)     from public, anon;
revoke all on function public.check_can_delete_account() from public, anon;
revoke all on function public.delete_my_account()   from public, anon;
grant execute on function public.leave_coach(uuid)   to authenticated;
grant execute on function public.check_can_delete_account() to authenticated;
grant execute on function public.delete_my_account() to authenticated;

-- 4. Publishing a week already sends the athlete one summary, so don't add one per session.
create or replace trigger on_workout_assigned
  after insert on public.workout_assignments
  for each row when (new.block_week_id is null)
  execute function public.notify_workout_assignment();

-- 5. People can remove the files they uploaded.
drop policy if exists "Users can delete their own uploads" on storage.objects;
create policy "Users can delete their own uploads" on storage.objects for delete to authenticated
  using (bucket_id in ('message-attachments', 'program-imports') and owner_id = (select auth.uid())::text);

commit;
