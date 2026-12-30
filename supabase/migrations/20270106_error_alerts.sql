-- ════════════════════════════════════════════════════════════════════
-- Error alerts: the app reports errors here, and each new kind of error notifies the owner in the app.
-- After running this, add whoever should get the alerts:
--   insert into app_admins (user_id) select id from profiles where username = '…';
-- Read them with: select * from app_errors order by last_seen desc;  Idempotent.
-- ════════════════════════════════════════════════════════════════════

begin;

create table if not exists public.app_admins (
  user_id uuid primary key references public.profiles(id) on delete cascade
);
create table if not exists public.app_errors (
  id         uuid primary key default gen_random_uuid(),
  message    text not null,
  place      text not null default '',
  path       text not null default '',
  times      integer not null default 1,
  first_seen timestamptz not null default now(),
  last_seen  timestamptz not null default now(),
  unique (message, place)
);
-- No policies: only the dashboard and the function below reach these tables
alter table public.app_admins enable row level security;
alter table public.app_errors enable row level security;

create or replace function public.report_app_error(p_message text, p_place text, p_path text)
returns void language plpgsql security definer set search_path = public as $$
declare
  is_new boolean;
begin
  if coalesce(p_message, '') = '' then return; end if;
  -- Anyone can call this, so a flood stops at 100 new kinds an hour
  if (select count(*) from app_errors where first_seen > now() - interval '1 hour') >= 100 then return; end if;

  insert into app_errors (message, place, path)
  values (left(p_message, 300), left(coalesce(p_place, ''), 200), left(coalesce(p_path, ''), 200))
  on conflict (message, place) do update
     set times = app_errors.times + 1, last_seen = now(), path = excluded.path
  returning times = 1 into is_new;

  if is_new then
    insert into notifications (user_id, type, title, message)
    select user_id, 'app_error', 'New error in the app',
           left(concat_ws(' ', nullif(p_place, ''), p_message, 'on', p_path), 300)
      from app_admins;
  end if;
end $$;

revoke all on function public.report_app_error(text, text, text) from public;
grant execute on function public.report_app_error(text, text, text) to anon, authenticated;

commit;
