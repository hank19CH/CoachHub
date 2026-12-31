-- ════════════════════════════════════════════════════════════════════
-- Adults only (Henry, 31 December 2026). Adds "are you 18 or over?" to the question about where people
-- live (20270114), behind the same gate: until it is answered the data API refuses the account, and an
-- account whose owner says they are under 18 is locked like one in a state we don't serve.
--
-- Accounts that existed before this are asked at their next visit. We keep yes or no, never an age or a
-- date of birth. Run this just before releasing the app: older pages can't answer the new question.
-- Idempotent.
-- ════════════════════════════════════════════════════════════════════

begin;

-- Empty: not asked yet
alter table public.account_eligibility add column if not exists adult boolean;

/* 'ok', 'ask' (something not answered, or over a year ago) or 'blocked' */
create or replace function public.eligibility_of(p_user uuid)
returns text language sql stable security definer set search_path = public as $$
  select coalesce((select case when r.blocked or not e.adult then 'blocked'
                               when e.adult is null or e.confirmed_at < now() - interval '1 year' then 'ask'
                               else 'ok' end
                     from account_eligibility e join regions r on r.code = e.region
                    where e.user_id = p_user), 'ask');
$$;

create or replace function public.my_eligibility()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'status', eligibility_of(auth.uid()),
    'region', (select region from account_eligibility where user_id = auth.uid()),
    'adult', (select adult from account_eligibility where user_id = auth.uid()),
    'user_type', (select user_type from profiles where id = auth.uid())); -- empty: no profile yet
$$;

-- Both answers at once. Returns 'ok', 'blocked' (account locked) or 'refused' (nothing kept).
drop function if exists public.set_region(text);
create or replace function public.set_eligibility(p_region text, p_adult boolean)
returns text language plpgsql security definer set search_path = public as $$
declare
  me         uuid := auth.uid();
  is_blocked boolean;
  was        text := eligibility_of(me);
  my_name    text;
begin
  if me is null then raise exception 'NOT_SIGNED_IN'; end if;
  if p_adult is null then raise exception 'BAD_AGE'; end if;
  select blocked or not p_adult into is_blocked from regions where code = p_region;
  if not found then raise exception 'BAD_REGION'; end if;

  select display_name into my_name from profiles where id = me;
  if is_blocked and not found then
    delete from auth.users where id = me;
    return 'refused';
  end if;

  insert into account_eligibility (user_id, region, adult) values (me, p_region, p_adult)
  on conflict (user_id) do update set region = excluded.region, adult = excluded.adult, confirmed_at = now();
  if not is_blocked then return 'ok'; end if;

  -- The people they train with need to know, but not why
  if was <> 'blocked' then
    insert into notifications (user_id, type, title, message, action_url)
    select athlete_id, 'account_locked', my_name || '’s account is closed for now',
           'They can’t see your training or answer you. Your results are still yours.', '/athlete/dashboard'
      from coach_athletes where coach_id = me and status = 'active'
    union all
    select coach_id, 'account_locked', my_name || '’s account is closed for now',
           'They can’t open their sessions, and you can’t see their results.', '/coach/athletes'
      from coach_athletes where athlete_id = me and status = 'active';
  end if;
  return 'blocked';
end $$;
revoke all on function public.set_eligibility(text, boolean) from public, anon;
grant execute on function public.set_eligibility(text, boolean) to authenticated;

-- The gate, as in 20270114 with the new function's name in the list
create or replace function public.check_request()
returns void language plpgsql stable security definer set search_path = public as $$
declare
  me     uuid := auth.uid();
  p      text := regexp_replace(ltrim(coalesce(current_setting('request.path', true), ''), '/'), '^rest/v1/', '');
  status text;
begin
  if me is null -- signed out, or the server itself
     or p in ('regions', 'rpc/my_eligibility', 'rpc/set_eligibility', 'rpc/my_subscriptions', 'rpc/my_message_files',
              'rpc/check_can_delete_account', 'rpc/delete_my_account', 'rpc/report_app_error') then
    return;
  end if;
  status := eligibility_of(me);
  if status <> 'ok' then
    raise sqlstate 'PGRST' using
      message = json_build_object('code', 'REGION', 'message', case status when 'ask' then 'REGION_NEEDED' else 'REGION_BLOCKED' end)::text,
      detail = json_build_object('status', 403, 'headers', json_build_object())::text;
  end if;
end $$;

-- The admin portal's list of locked accounts. The reason is left out.
create or replace function public.admin_locked_accounts()
returns table (id uuid, username text, display_name text, since timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_admin();
  return query select p.id, p.username::text, p.display_name::text, e.confirmed_at
    from account_eligibility e join profiles p on p.id = e.user_id
   where eligibility_of(e.user_id) = 'blocked'
   order by e.confirmed_at;
end $$;

commit;
notify pgrst, 'reload schema';
