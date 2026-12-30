-- ════════════════════════════════════════════════════════════════════
-- Round 3: selling programs and services. Builds on 20261104_storefront.sql. Safe to re-run.
--
--   1. One-off services, spots, "apply first", and a snapshot of what was bought on each order
--   2. store_payments    — every charge (first payment and renewals) and what was refunded
--   3. store_reviews     — reviews only a buyer can leave
--   4. coach_applications— an athlete applies, the coach accepts or declines
--   5. Coach page        — headline, about, video; get_storefront() and find_coaches()
--   6. Rules that money depends on: joining a roster needs an invite, an accepted application or a
--      purchase; coaches can't change their own CoachHub plan; nobody leaves a coach while still paying
-- ════════════════════════════════════════════════════════════════════
begin;

-- ─── 1. Products and orders ─────────────────────────────────────────
alter table public.store_products
  add column if not exists requires_application boolean not null default false,
  add column if not exists max_active integer check (max_active between 1 and 1000),        -- spots, null = no limit
  add column if not exists turnaround_days integer check (turnaround_days between 1 and 90), -- services
  add column if not exists buyer_question text check (char_length(buyer_question) <= 300);   -- services

alter table public.store_products drop constraint if exists store_products_kind_check;
alter table public.store_products add constraint store_products_kind_check
  check (kind in ('program', 'service', 'coaching', 'squad'));
alter table public.store_products drop constraint if exists store_products_interval_matches_kind;
alter table public.store_products add constraint store_products_interval_matches_kind
  check ((kind in ('program', 'service')) = (billing_interval is null));

-- Deleting a plan or group used to fail when a live product pointed at it. Take the product down instead.
create or replace function public.unpublish_empty_product()
returns trigger language plpgsql set search_path = public as $$
begin
  if (new.kind = 'program' and old.plan_id is not null and new.plan_id is null)
     or (new.kind = 'squad' and old.group_id is not null and new.group_id is null) then
    new.is_published := false;
  end if;
  return new;
end $$;
drop trigger if exists unpublish_empty_product on public.store_products;
create trigger unpublish_empty_product before update of plan_id, group_id on public.store_products
  for each row execute function public.unpublish_empty_product();

alter table public.store_orders drop constraint if exists store_orders_kind_check;
alter table public.store_orders add constraint store_orders_kind_check
  check (kind in ('program', 'service', 'coaching', 'squad'));
alter table public.store_orders
  -- What was bought, kept as it was at checkout even if the product changes or goes
  add column if not exists plan_id  uuid references public.plans(id) on delete set null,
  add column if not exists group_id uuid references public.groups(id) on delete set null,
  add column if not exists start_date date,              -- programs: the week the buyer chose
  add column if not exists question text,                -- services
  add column if not exists answer text check (char_length(answer) <= 2000),
  add column if not exists due_date date,
  add column if not exists delivered_at timestamptz,     -- services: marked by the coach
  add column if not exists stripe_customer_id text,
  add column if not exists ended_by_coach boolean not null default false, -- the buyer can't undo this one
  add column if not exists fulfilling_at timestamptz;    -- claim, so two Stripe events can't deliver twice
create index if not exists store_orders_product_idx on public.store_orders (product_id, status);

alter table public.coach_payout_accounts add column if not exists portal_configuration_id text;

-- Which purchase put a session on the calendar. Coaches republishing a plan skip these.
alter table public.workout_assignments
  add column if not exists store_order_id uuid references public.store_orders(id) on delete set null;
create index if not exists workout_assignments_store_order_idx on public.workout_assignments (store_order_id);

-- ─── 2. Payments ────────────────────────────────────────────────────
create table if not exists public.store_payments (
  id                        uuid primary key default gen_random_uuid(),
  order_id                  uuid not null references public.store_orders(id) on delete cascade,
  coach_id                  uuid not null references public.profiles(id) on delete cascade,
  buyer_id                  uuid not null references public.profiles(id) on delete cascade,
  amount_cents              integer not null,
  fee_cents                 integer not null default 0,
  refunded_cents            integer not null default 0,
  currency                  text not null,
  stripe_payment_intent_id  text unique,
  stripe_invoice_id         text unique,
  paid_at                   timestamptz not null default now()
);
create index if not exists store_payments_coach_idx on public.store_payments (coach_id, paid_at desc);
create index if not exists store_payments_order_idx on public.store_payments (order_id, paid_at desc);
alter table public.store_payments enable row level security;
drop policy if exists store_payments_select_party on public.store_payments;
create policy store_payments_select_party on public.store_payments
  for select to authenticated using (buyer_id = (select auth.uid()) or coach_id = (select auth.uid()));

-- ─── 3. Reviews ─────────────────────────────────────────────────────
create table if not exists public.store_reviews (
  order_id    uuid primary key references public.store_orders(id) on delete cascade,
  coach_id    uuid not null references public.profiles(id) on delete cascade,
  buyer_id    uuid not null references public.profiles(id) on delete cascade,
  rating      integer not null check (rating between 1 and 5),
  body        text check (char_length(body) <= 1000),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists store_reviews_coach_idx on public.store_reviews (coach_id, created_at desc);
alter table public.store_reviews enable row level security;
drop policy if exists store_reviews_select_party on public.store_reviews;
create policy store_reviews_select_party on public.store_reviews
  for select to authenticated using (buyer_id = (select auth.uid()) or coach_id = (select auth.uid()));
drop policy if exists store_reviews_delete_own on public.store_reviews;
create policy store_reviews_delete_own on public.store_reviews
  for delete to authenticated using (buyer_id = (select auth.uid()));
-- Everyone else reads reviews through get_storefront().

create or replace function public.leave_store_review(p_order_id uuid, p_rating integer, p_body text)
returns void language plpgsql security definer set search_path = public as $$
declare
  o store_orders;
begin
  select * into o from store_orders where id = p_order_id and buyer_id = auth.uid();
  if not found or o.fulfilled_at is null or o.status not in ('paid', 'active', 'past_due', 'canceled')
     or (o.kind = 'service' and o.delivered_at is null) then
    raise exception 'CANNOT_REVIEW';
  end if;
  insert into store_reviews (order_id, coach_id, buyer_id, rating, body)
  values (o.id, o.coach_id, o.buyer_id, p_rating, nullif(trim(p_body), ''))
  on conflict (order_id) do update set rating = excluded.rating, body = excluded.body, updated_at = now();
end $$;

-- ─── 4. Applications ────────────────────────────────────────────────
create table if not exists public.coach_applications (
  id           uuid primary key default gen_random_uuid(),
  coach_id     uuid not null references public.profiles(id) on delete cascade,
  athlete_id   uuid not null references public.profiles(id) on delete cascade,
  product_id   uuid references public.store_products(id) on delete cascade,  -- null = coaching in general
  message      text not null check (char_length(message) between 1 and 2000),
  status       text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'withdrawn')),
  reply        text check (char_length(reply) <= 1000),
  created_at   timestamptz not null default now(),
  decided_at   timestamptz
);
create unique index if not exists coach_applications_one_pending on public.coach_applications
  (coach_id, athlete_id, coalesce(product_id, '00000000-0000-0000-0000-000000000000'::uuid)) where status = 'pending';
create index if not exists coach_applications_coach_idx on public.coach_applications (coach_id, status, created_at desc);
create index if not exists coach_applications_athlete_idx on public.coach_applications (athlete_id, created_at desc);
alter table public.coach_applications enable row level security;
drop policy if exists coach_applications_select_party on public.coach_applications;
create policy coach_applications_select_party on public.coach_applications
  for select to authenticated using (athlete_id = (select auth.uid()) or coach_id = (select auth.uid()));

create or replace function public.apply_to_coach(p_coach_id uuid, p_product_id uuid, p_message text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  me profiles;
  item store_products;
  new_id uuid;
begin
  select * into me from profiles where id = auth.uid();
  if me.user_type is distinct from 'athlete' then raise exception 'ATHLETES_ONLY'; end if;
  if not exists (select 1 from profiles where id = p_coach_id and user_type = 'coach') or is_blocked_with(p_coach_id) then
    raise exception 'NOT_ACCEPTING';
  end if;
  if p_product_id is null then
    if not coalesce((select accepts_athletes from coach_profiles where id = p_coach_id), false) then
      raise exception 'NOT_ACCEPTING';
    end if;
    if is_coaching_with(p_coach_id) then raise exception 'ALREADY_COACHED'; end if;
  else
    select * into item from store_products
     where id = p_product_id and coach_id = p_coach_id and is_published and requires_application;
    if not found then raise exception 'NOT_ACCEPTING'; end if;
  end if;
  if exists (select 1 from coach_applications where coach_id = p_coach_id and athlete_id = me.id
              and product_id is not distinct from p_product_id and status = 'pending') then
    raise exception 'ALREADY_APPLIED';
  end if;
  if (select count(*) from coach_applications where athlete_id = me.id and created_at > now() - interval '1 day') >= 10 then
    raise exception 'TOO_MANY_APPLICATIONS';
  end if;

  insert into coach_applications (coach_id, athlete_id, product_id, message)
  values (p_coach_id, me.id, p_product_id, trim(p_message)) returning id into new_id;
  insert into notifications (user_id, actor_id, type, entity_type, entity_id, title, message, action_url)
  values (p_coach_id, me.id, 'store_application', 'coach_application', new_id, me.display_name || ' applied to train with you',
          coalesce(item.title, 'Coaching'), '/coach/store');
  return new_id;
end $$;

create or replace function public.decide_application(p_id uuid, p_accept boolean, p_reply text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  a coach_applications;
  coach profiles;
begin
  select * into a from coach_applications where id = p_id and coach_id = auth.uid() and status = 'pending' for update;
  if not found then raise exception 'NOT_PENDING'; end if;
  select * into coach from profiles where id = a.coach_id;

  -- General coaching: accepting puts them on the roster. For a product, they pay first.
  if p_accept and a.product_id is null and not is_coaching_with(a.athlete_id) then
    if not can_add_athlete(a.coach_id) then raise exception 'SEAT_LIMIT_REACHED'; end if;
    insert into coach_athletes (coach_id, athlete_id, status, invited_via, started_at)
    values (a.coach_id, a.athlete_id, 'active', 'application', now())
    on conflict (coach_id, athlete_id) do update
      set status = 'active', invited_via = 'application', started_at = now(), ended_at = null;
  end if;

  update coach_applications set status = case when p_accept then 'accepted' else 'declined' end,
         reply = nullif(trim(p_reply), ''), decided_at = now() where id = p_id;
  insert into notifications (user_id, actor_id, type, entity_type, entity_id, title, message, action_url)
  values (a.athlete_id, a.coach_id, case when p_accept then 'store_accepted' else 'store_declined' end, 'coach_application', a.id,
          coach.display_name || case when p_accept then ' accepted your application' else ' can''t take you on right now' end,
          coalesce(nullif(trim(p_reply), ''),
                   case when not p_accept then 'You can still follow them, or look for another coach.'
                        when a.product_id is null then 'You''re on their roster. Your sessions will appear in your plan.'
                        else 'Finish signing up on their page to get started.' end),
          case when p_accept and a.product_id is null then '/athlete/dashboard' else '/store/' || coach.username end);
end $$;

create or replace function public.withdraw_application(p_id uuid)
returns void language sql security definer set search_path = public as $$
  update coach_applications set status = 'withdrawn', decided_at = now()
   where id = p_id and athlete_id = auth.uid() and status = 'pending';
$$;

-- ─── Services: the coach marks the work done ────────────────────────
create or replace function public.mark_order_delivered(p_order_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  o store_orders;
begin
  update store_orders set delivered_at = now(), updated_at = now()
   where id = p_order_id and coach_id = auth.uid() and kind = 'service' and status = 'paid' and delivered_at is null
  returning * into o;
  if not found then raise exception 'NOT_FOUND'; end if;
  insert into notifications (user_id, actor_id, type, entity_type, entity_id, title, message, action_url)
  values (o.buyer_id, o.coach_id, 'store_delivered', 'store_order', o.id, 'Done: ' || o.title,
          'Your coach has finished this. Tell others how it went with a review.', '/purchases');
end $$;

-- ─── Delivery: one worker at a time per order ───────────────────────
-- Stripe can send the same payment twice at once, and the buyer's return does the same work. Whoever
-- gets the row back delivers; a claim older than two minutes is taken to have crashed. (Not an update
-- through the API: with an "or" filter PostgREST makes the change but hands back no row.)
create or replace function public.claim_store_order(p_order_id uuid)
returns setof store_orders language sql security definer set search_path = public as $$
  update store_orders set fulfilling_at = now()
   where id = p_order_id and fulfilled_at is null and (fulfilling_at is null or fulfilling_at < now() - interval '2 minutes')
  returning *;
$$;

-- Buyers and sellers (and applicants) can see who they are dealing with, even with a private account.
create or replace function public.has_store_contact(other_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from store_orders
                  where status not in ('pending', 'expired')
                    and ((coach_id = auth.uid() and buyer_id = other_user) or (buyer_id = auth.uid() and coach_id = other_user)))
      or exists (select 1 from coach_applications
                  where status <> 'withdrawn'
                    and ((coach_id = auth.uid() and athlete_id = other_user) or (athlete_id = auth.uid() and coach_id = other_user)));
$$;
drop policy if exists "Buyers and sellers can see each other" on public.profiles;
create policy "Buyers and sellers can see each other" on public.profiles
  for select to authenticated using (public.has_store_contact(id));

-- ─── 5. Coach page and finding a coach ──────────────────────────────
alter table public.coach_profiles
  add column if not exists store_headline text check (char_length(store_headline) <= 140),
  add column if not exists store_about text check (char_length(store_about) <= 4000),
  add column if not exists store_video_url text check (char_length(store_video_url) <= 500);

create or replace function public.store_spots_left(p_product_id uuid)
returns integer language sql stable security definer set search_path = public as $$
  select greatest(p.max_active - (select count(*)::int from store_orders o
                                   where o.product_id = p.id and o.status in ('active', 'past_due')), 0)
    from store_products p where p.id = p_product_id and p.max_active is not null and p.kind in ('coaching', 'squad');
$$;

-- Everything the public coach page shows, in one call. Null when there is no page this viewer may see.
create or replace function public.get_storefront(p_username text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'coach', jsonb_build_object(
      'id', p.id, 'username', p.username, 'display_name', p.display_name, 'avatar_url', p.avatar_url, 'bio', p.bio,
      'headline', c.store_headline, 'about', c.store_about, 'video_url', c.store_video_url,
      'qualifications', c.qualifications, 'experience_years', c.experience_years, 'location', c.location,
      'website_url', c.website_url, 'specialties', coalesce(c.specialties, '{}'),
      'accepts_athletes', coalesce(c.accepts_athletes, false),
      'sports', (select coalesce(jsonb_agg(s.name order by s.name), '[]') from sports s where s.id = any (p.sport_ids))),
    'open', coach_store_open(p.id),
    'is_my_coach', is_coaching_with(p.id),
    'products', (
      select coalesce(jsonb_agg(to_jsonb(sp) - 'plan_id' - 'group_id' || jsonb_build_object(
               'weeks', (select count(*) from training_blocks b join block_weeks w on w.training_block_id = b.id where b.plan_id = sp.plan_id),
               'sessions', (select count(*) from training_blocks b join block_weeks w on w.training_block_id = b.id
                              join plan_sessions s on s.block_week_id = w.id where b.plan_id = sp.plan_id),
               'spots_left', store_spots_left(sp.id),
               'mine', exists (select 1 from store_orders o where o.product_id = sp.id and o.buyer_id = auth.uid()
                                and (o.status in ('active', 'past_due') or (o.kind = 'program' and o.status = 'paid'))),
               'application', (select a.status from coach_applications a where a.product_id = sp.id and a.athlete_id = auth.uid()
                                order by a.created_at desc limit 1)
             ) order by sp.sort_order, sp.created_at), '[]')
        from store_products sp where sp.coach_id = p.id and sp.is_published),
    'application', (select a.status from coach_applications a where a.coach_id = p.id and a.product_id is null
                     and a.athlete_id = auth.uid() order by a.created_at desc limit 1),
    'rating', (select round(avg(rating), 1) from store_reviews where coach_id = p.id),
    'review_count', (select count(*) from store_reviews where coach_id = p.id),
    'reviews', (
      select coalesce(jsonb_agg(r order by r.created_at desc), '[]') from (
        select v.rating, v.body, v.created_at, o.title as product, b.display_name as name
          from store_reviews v join store_orders o on o.id = v.order_id join profiles b on b.id = v.buyer_id
         where v.coach_id = p.id order by v.created_at desc limit 20) r))
    from profiles p left join coach_profiles c on c.id = p.id
   where p.username = p_username and p.user_type = 'coach'
     and not is_blocked_with(p.id)
     and (not coalesce(p.is_private, false) or p.id = auth.uid() or is_coaching_with(p.id) or has_store_contact(p.id)
          or exists (select 1 from follows f where f.follower_id = auth.uid() and f.following_id = p.id and f.status = 'active'));
$$;

create or replace function public.find_coaches(p_search text default null, p_sport_id uuid default null, p_limit integer default 20, p_offset integer default 0)
returns table (id uuid, username text, display_name text, avatar_url text, headline text, location text, experience_years integer,
               specialties text[], sports text[], accepts_athletes boolean, rating numeric, review_count bigint,
               from_price_cents integer, from_currency text, from_interval text)
language sql stable security definer set search_path = public as $$
  with q as (
    select '%' || replace(replace(replace(trim(coalesce(p_search, '')), '\', '\\'), '%', '\%'), '_', '\_') || '%' as pat
  )
  select p.id, p.username, p.display_name, p.avatar_url, coalesce(c.store_headline, p.bio), c.location, c.experience_years,
         coalesce(c.specialties, '{}'), (select coalesce(array_agg(s.name order by s.name), '{}') from sports s where s.id = any (p.sport_ids)),
         coalesce(c.accepts_athletes, false), r.rating, coalesce(r.n, 0), f.price_cents, f.currency, f.billing_interval
    from q, profiles p
    join coach_profiles c on c.id = p.id
    left join lateral (select round(avg(v.rating), 1) as rating, count(*) as n from store_reviews v where v.coach_id = p.id) r on true
    left join lateral (select sp.price_cents, sp.currency, sp.billing_interval from store_products sp
                        where sp.coach_id = p.id and sp.is_published and coach_store_open(p.id)
                        order by sp.price_cents limit 1) f on true
   where auth.uid() is not null and p.id <> auth.uid() and p.user_type = 'coach' and not coalesce(p.is_private, false)
     and p.onboarding_completed_at is not null
     and not is_blocked_with(p.id)
     and (coalesce(c.accepts_athletes, false) or f.price_cents is not null)
     and (p_sport_id is null or p_sport_id = any (p.sport_ids))
     and (p.display_name ilike q.pat or p.username ilike q.pat or c.location ilike q.pat or c.store_headline ilike q.pat
          or array_to_string(c.specialties, ' ') ilike q.pat
          or exists (select 1 from sports s where s.id = any (p.sport_ids) and s.name ilike q.pat))
   order by (f.price_cents is not null) desc, coalesce(r.n, 0) desc, r.rating desc nulls last, p.created_at, p.id
   limit least(greatest(p_limit, 1), 50) offset greatest(p_offset, 0);
$$;

-- ─── 6. Rules that money depends on ─────────────────────────────────
-- An athlete could add themselves to any coach's roster, so paid coaching could be had for nothing.
-- Joining now needs one of the coach's live invite codes and a free seat. (Accepted applications and
-- purchases are written by the functions above and the payment webhook, not by the athlete.)
create or replace function public.can_join_with_code(p_coach_id uuid, p_code text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from invite_codes where coach_id = p_coach_id and code = p_code and is_active
                    and (expires_at is null or expires_at > now()))
     and can_add_athlete(p_coach_id);
$$;
drop policy if exists "Athletes can create own relationships" on public.coach_athletes;
create policy "Athletes can create own relationships" on public.coach_athletes for insert to authenticated
  with check (athlete_id = (select auth.uid()) and can_join_with_code(coach_id, invite_code));
drop policy if exists "Athletes can rejoin a coach" on public.coach_athletes;
create policy "Athletes can rejoin a coach" on public.coach_athletes for update to authenticated
  using (athlete_id = (select auth.uid()) and status <> 'active')
  with check (athlete_id = (select auth.uid()) and can_join_with_code(coach_id, invite_code));

-- Coaches could edit their own CoachHub plan, seat limit and verified badge. Only Stripe events and staff may.
create or replace function public.guard_coach_billing()
returns trigger language plpgsql set search_path = public as $$
begin
  if coalesce(auth.role(), '') not in ('authenticated', 'anon') then return new; end if;
  if tg_op = 'INSERT' then
    new.is_verified := false; new.subscription_tier := 'free'; new.subscription_status := 'inactive';
    new.stripe_customer_id := null; new.stripe_subscription_id := null; new.is_beta_user := false;
    new.trial_ends_at := null; new.subscription_started_at := null; new.subscription_ends_at := null;
    new.athlete_limit := 3; new.bonus_seats_granted := 0;
    return new;
  end if;
  if (new.is_verified, new.subscription_tier, new.subscription_status, new.stripe_customer_id, new.stripe_subscription_id,
      new.is_beta_user, new.trial_ends_at, new.subscription_started_at, new.subscription_ends_at, new.athlete_limit)
     is distinct from
     (old.is_verified, old.subscription_tier, old.subscription_status, old.stripe_customer_id, old.stripe_subscription_id,
      old.is_beta_user, old.trial_ends_at, old.subscription_started_at, old.subscription_ends_at, old.athlete_limit)
     -- the app hands out three bonus seats once, on the Coach plan
     or (new.bonus_seats_granted is distinct from old.bonus_seats_granted
         and not (old.bonus_seats_granted = 0 and new.bonus_seats_granted = 3 and old.subscription_tier = 'coach')) then
    raise exception 'Your plan can only be changed from Billing' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists guard_coach_billing on public.coach_profiles;
create trigger guard_coach_billing before insert or update on public.coach_profiles
  for each row execute function public.guard_coach_billing();

-- Leaving a coach (or being removed) while a subscription still renews would keep charging the athlete.
create or replace function public.guard_paying_athlete()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and exists (
       select 1 from store_orders where coach_id = old.coach_id and buyer_id = old.athlete_id
          and status in ('active', 'past_due') and stripe_subscription_id is not null and not cancel_at_period_end) then
    raise exception 'SUBSCRIPTION_ACTIVE';
  end if;
  return new;
end $$;
drop trigger if exists guard_paying_athlete on public.coach_athletes;
create trigger guard_paying_athlete before update of status on public.coach_athletes
  for each row when (old.status = 'active' and new.status is distinct from 'active')
  execute function public.guard_paying_athlete();

-- A buyer of a one-off program is not on the coach's roster, so the coach doesn't see those sessions or
-- their results (which follow what can be seen here), and isn't told when one is finished.
drop policy if exists "Bought programs are private to the buyer" on public.workout_assignments;
create policy "Bought programs are private to the buyer" on public.workout_assignments as restrictive for all to authenticated
  using (store_order_id is null or athlete_id = (select auth.uid()) or is_coaching_with(athlete_id));

create or replace function public.notify_workout_completion()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  workout_name text;
  athlete_name text;
  v_coach_id uuid;
  v_order_id uuid;
begin
  select w.name, wa.coach_id, wa.store_order_id into workout_name, v_coach_id, v_order_id
    from workout_assignments wa join workouts w on w.id = wa.workout_id where wa.id = new.assignment_id;
  if v_order_id is not null and not exists (
       select 1 from coach_athletes where coach_id = v_coach_id and athlete_id = new.athlete_id and status = 'active') then
    return new;
  end if;
  select display_name into athlete_name from profiles where id = new.athlete_id;

  perform create_notification(
    v_coach_id, new.athlete_id, 'workout_completed', 'workout_completion', new.id,
    case when new.has_pb then 'Athlete completed workout with PR!' else 'Athlete completed workout' end,
    athlete_name || ' completed "' || coalesce(workout_name, 'Workout') || '"'
      || case when new.has_pb then ' and set a new personal best!' else '' end,
    '/coach/athletes');
  return new;
end $$;

-- Bought sessions belong to the buyer: they survive leaving the coach and the coach closing their account.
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

  delete from workout_assignments where athlete_id = me and coach_id = p_coach_id and status = 'pending' and store_order_id is null;
  delete from plan_athletes pa using plans p
   where p.id = pa.plan_id and p.coach_id = p_coach_id and pa.athlete_id = me;
  delete from group_members gm using groups g
   where g.id = gm.group_id and g.coach_id = p_coach_id and gm.athlete_id = me;

  insert into notifications (user_id, actor_id, type, title, message, action_url)
  select p_coach_id, me, 'athlete_left', display_name || ' has left your roster',
         'You no longer have access to their training.', '/coach/athletes'
    from profiles where id = me;
end $$;

create or replace function public.check_can_delete_account()
returns void language plpgsql stable security definer set search_path = public as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'NOT_SIGNED_IN';
  end if;
  -- Stripe would keep charging a subscription nobody can reach any more. A buyer who has already
  -- cancelled won't be charged again, so they can go; a coach still owes their clients the paid period.
  if exists (select 1 from coach_profiles
              where id = me and stripe_subscription_id is not null
                and subscription_status in ('active', 'trialing', 'past_due'))
     or exists (select 1 from store_orders
              where stripe_subscription_id is not null and status in ('active', 'past_due')
                and (coach_id = me or (buyer_id = me and not cancel_at_period_end)))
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

  delete from workout_assignments where coach_id = me and status = 'pending' and store_order_id is null;
  -- Workouts nobody has done are the coach's own work; the ones athletes finished or bought are kept for them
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

-- ─── Who may call and write what ────────────────────────────────────
revoke insert, update, delete, truncate on public.coach_payout_accounts, public.store_orders, public.store_payments, public.coach_applications from anon, authenticated;
revoke insert, update, truncate on public.store_reviews from anon, authenticated;

revoke all on function public.leave_store_review(uuid, integer, text)    from public, anon;
revoke all on function public.apply_to_coach(uuid, uuid, text)           from public, anon;
revoke all on function public.decide_application(uuid, boolean, text)    from public, anon;
revoke all on function public.withdraw_application(uuid)                 from public, anon;
revoke all on function public.mark_order_delivered(uuid)                 from public, anon;
revoke all on function public.has_store_contact(uuid)                    from public, anon;
revoke all on function public.can_join_with_code(uuid, text)             from public, anon;
revoke all on function public.find_coaches(text, uuid, integer, integer) from public, anon;
revoke all on function public.claim_store_order(uuid) from public, anon, authenticated;
grant execute on function public.claim_store_order(uuid) to service_role;
grant execute on function public.leave_store_review(uuid, integer, text),
  public.apply_to_coach(uuid, uuid, text), public.decide_application(uuid, boolean, text),
  public.withdraw_application(uuid), public.mark_order_delivered(uuid), public.has_store_contact(uuid),
  public.can_join_with_code(uuid, text), public.find_coaches(text, uuid, integer, integer) to authenticated;
grant execute on function public.get_storefront(text), public.store_spots_left(uuid) to anon, authenticated;

commit;
