-- ════════════════════════════════════════════════════════════════════
-- Nobody from a state we don't serve (Washington, Nevada and Connecticut, for their health data laws).
--
-- TO CHANGE THE LIST: open the `regions` table in Supabase and tick or untick `blocked`. It takes effect
-- at once, for new and existing accounts, and the terms page follows it. No release needed.
--
-- Everyone says which state they live in, and again once a year. Until they do, or if the state is
-- blocked, check_request() refuses their API calls apart from the few needed to answer, stop paying
-- and delete the account. Someone turned away before they have a profile leaves nothing behind.
-- We keep the state only: no address, city or country.
--
-- Another entry question (such as age) belongs here too: a column on account_eligibility, a rule in
-- eligibility_of(), and a field on src/views/EligibilityView.vue and SignupView.vue.
-- Idempotent.
-- ════════════════════════════════════════════════════════════════════

begin;

-- 1. The list. Running this again keeps any later changes to `blocked`.
create table if not exists public.regions (
  code    text primary key,
  name    text not null,
  blocked boolean not null default false
);
insert into public.regions (code, name, blocked)
select v.code, v.name, v.code in ('US-WA', 'US-NV', 'US-CT') from (values
  ('US-AL','Alabama'),('US-AK','Alaska'),('US-AS','American Samoa'),('US-AZ','Arizona'),('US-AR','Arkansas'),
  ('US-CA','California'),('US-CO','Colorado'),('US-CT','Connecticut'),('US-DE','Delaware'),
  ('US-DC','District of Columbia'),('US-FL','Florida'),('US-GA','Georgia'),('US-GU','Guam'),('US-HI','Hawaii'),
  ('US-ID','Idaho'),('US-IL','Illinois'),('US-IN','Indiana'),('US-IA','Iowa'),('US-KS','Kansas'),
  ('US-KY','Kentucky'),('US-LA','Louisiana'),('US-ME','Maine'),('US-MD','Maryland'),('US-MA','Massachusetts'),
  ('US-MI','Michigan'),('US-MN','Minnesota'),('US-MS','Mississippi'),('US-MO','Missouri'),('US-MT','Montana'),
  ('US-NE','Nebraska'),('US-NV','Nevada'),('US-NH','New Hampshire'),('US-NJ','New Jersey'),('US-NM','New Mexico'),
  ('US-NY','New York'),('US-NC','North Carolina'),('US-ND','North Dakota'),('US-MP','Northern Mariana Islands'),
  ('US-OH','Ohio'),('US-OK','Oklahoma'),('US-OR','Oregon'),('US-PA','Pennsylvania'),('US-PR','Puerto Rico'),
  ('US-RI','Rhode Island'),('US-SC','South Carolina'),('US-SD','South Dakota'),('US-TN','Tennessee'),('US-TX','Texas'),
  ('US-VI','U.S. Virgin Islands'),('US-UT','Utah'),('US-VT','Vermont'),('US-VA','Virginia'),('US-WA','Washington'),
  ('US-WV','West Virginia'),('US-WI','Wisconsin'),('US-WY','Wyoming'),
  ('OTHER','Outside the United States')) v(code, name)
on conflict (code) do nothing;

alter table public.regions enable row level security;
revoke all on public.regions from anon, authenticated;
grant select on public.regions to anon, authenticated;
drop policy if exists "Anyone can read the list" on public.regions;
create policy "Anyone can read the list" on public.regions for select using (true);

-- 2. The answers. No policies: only the functions below reach them.
create table if not exists public.account_eligibility (
  user_id      uuid primary key references auth.users(id) on delete cascade,
  region       text not null references public.regions(code),
  confirmed_at timestamptz not null default now()
);
alter table public.account_eligibility enable row level security;
revoke all on public.account_eligibility from anon, authenticated;

/* 'ok', 'ask' (never answered, or over a year ago) or 'blocked' */
create or replace function public.eligibility_of(p_user uuid)
returns text language sql stable security definer set search_path = public as $$
  select coalesce((select case when r.blocked then 'blocked'
                               when e.confirmed_at < now() - interval '1 year' then 'ask'
                               else 'ok' end
                     from account_eligibility e join regions r on r.code = e.region
                    where e.user_id = p_user), 'ask');
$$;
create or replace function public.i_am_eligible()
returns boolean language sql stable security definer set search_path = public as $$
  select eligibility_of(auth.uid()) = 'ok';
$$;

create or replace function public.my_eligibility()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'status', eligibility_of(auth.uid()),
    'region', (select region from account_eligibility where user_id = auth.uid()),
    'user_type', (select user_type from profiles where id = auth.uid())); -- empty: no profile yet
$$;

-- 3. Answer, or change the answer. Returns 'ok', 'blocked' (account locked) or 'refused' (nothing kept).
create or replace function public.set_region(p_region text)
returns text language plpgsql security definer set search_path = public as $$
declare
  me         uuid := auth.uid();
  is_blocked boolean;
  was        text := eligibility_of(me);
  my_name    text;
begin
  if me is null then raise exception 'NOT_SIGNED_IN'; end if;
  select blocked into is_blocked from regions where code = p_region;
  if not found then raise exception 'BAD_REGION'; end if;

  select display_name into my_name from profiles where id = me;
  if is_blocked and not found then
    delete from auth.users where id = me;
    return 'refused';
  end if;

  insert into account_eligibility (user_id, region) values (me, p_region)
  on conflict (user_id) do update set region = excluded.region, confirmed_at = now();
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

-- 4. The gate, on every call to the data API (tables, functions and GraphQL).
--    Files are covered in 6. Not covered: Realtime, which only delivers, and AI drafting, which keeps nothing here.
create or replace function public.check_request()
returns void language plpgsql stable security definer set search_path = public as $$
declare
  me     uuid := auth.uid();
  p      text := regexp_replace(ltrim(coalesce(current_setting('request.path', true), ''), '/'), '^rest/v1/', '');
  status text;
begin
  if me is null -- signed out, or the server itself
     or p in ('regions', 'rpc/my_eligibility', 'rpc/set_region', 'rpc/my_subscriptions', 'rpc/my_message_files',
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

-- 5. What a locked account can still do: see what it pays for or sells, and delete itself.
create or replace function public.my_subscriptions()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'plan', exists (select 1 from coach_profiles where id = auth.uid() and stripe_subscription_id is not null
                       and subscription_status in ('active', 'trialing', 'past_due')),
    'orders', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'title', title, 'selling', coach_id = auth.uid(),
                                                'ends_at', case when cancel_at_period_end then current_period_end end) order by created_at)
                 from store_orders where auth.uid() in (buyer_id, coach_id) and stripe_subscription_id is not null
                  and status in ('active', 'past_due')), '[]'));
$$;
/* Files the person sent in messages, which the app removes before deleting the account */
create or replace function public.my_message_files()
returns setof text language sql stable security definer set search_path = public as $$
  select attachment_url from messages where sender_id = auth.uid() and attachment_url is not null;
$$;

-- 6. Files don't pass the gate in 4: no uploads, and no opening athletes' documents. People still reach their own, to delete them.
drop policy if exists "Uploads need an answer about where you live" on storage.objects;
create policy "Uploads need an answer about where you live" on storage.objects as restrictive for insert to authenticated
  with check ((select public.i_am_eligible()));
drop policy if exists "Shared documents need an answer about where you live" on storage.objects;
create policy "Shared documents need an answer about where you live" on storage.objects as restrictive for select to authenticated
  using (bucket_id <> 'athlete-documents' or (storage.foldername(name))[1] = (select auth.uid())::text or (select public.i_am_eligible()));

-- 7. A locked account is hidden like a suspended one, and coaches stop seeing a locked athlete's data.
create or replace function public.is_blocked_with(other_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from blocks
    where (blocker_id = auth.uid() and blocked_id = other_user)
       or (blocker_id = other_user and blocked_id = auth.uid())
  ) or exists (
    select 1 from account_suspensions where user_id = other_user and user_id is distinct from auth.uid()
  ) or (other_user is distinct from auth.uid() and eligibility_of(other_user) = 'blocked');
$$;
create or replace function public.is_my_athlete(p_athlete uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from coach_athletes
                  where coach_id = auth.uid() and athlete_id = p_athlete and status = 'active')
     and eligibility_of(p_athlete) <> 'blocked';
$$;

-- Checkout runs as the server, past the gate (otherwise as in 20270109)
create or replace function public.guard_suspended_sale()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from account_suspensions where user_id in (new.coach_id, new.buyer_id)) then
    raise exception 'ACCOUNT_SUSPENDED';
  end if;
  if eligibility_of(new.buyer_id) <> 'ok' or eligibility_of(new.coach_id) = 'blocked' then
    raise exception 'This can’t be sold here';
  end if;
  return new;
end $$;

-- 8. For the admin portal: who is locked and still has data here. The state is left out.
create or replace function public.admin_locked_accounts()
returns table (id uuid, username text, display_name text, since timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_admin();
  return query select p.id, p.username::text, p.display_name::text, e.confirmed_at
    from account_eligibility e join regions r on r.code = e.region and r.blocked join profiles p on p.id = e.user_id
   order by e.confirmed_at;
end $$;

-- 9. Nobody can write this notice themselves. A policy of its own, so it doesn't matter which other
--    migration last rewrote the list in "Only CoachHub sends its own notices".
drop policy if exists "Only CoachHub says an account is locked" on public.notifications;
create policy "Only CoachHub says an account is locked" on public.notifications as restrictive for insert to anon, authenticated
  with check (type <> 'account_locked');

do $$ declare f text; begin
  foreach f in array array['eligibility_of(uuid)', 'i_am_eligible()', 'my_eligibility()', 'set_region(text)', 'my_subscriptions()',
                           'my_message_files()', 'admin_locked_accounts()'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    if f <> 'eligibility_of(uuid)' then execute format('grant execute on function public.%s to authenticated', f); end if;
  end loop;
end $$;
grant execute on function public.check_request() to anon, authenticated, service_role;

commit;

-- Turns the gate in 4 on.
alter role authenticator set pgrst.db_pre_request = 'public.check_request';
notify pgrst, 'reload config';
notify pgrst, 'reload schema';
