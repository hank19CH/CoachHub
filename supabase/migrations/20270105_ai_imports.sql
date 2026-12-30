-- ════════════════════════════════════════════════════════════════════
-- AI program imports, 5 a month per coach. Idempotent.
--
-- One row per file read by the smart-import function. Coaches can see their
-- own rows but only the server writes them, so the limit can't be edited.
-- A file that couldn't be read doesn't use up an import, but 15 reads in a
-- month is the ceiling, because a failed read can still cost money.
--
-- Months are calendar months in UTC. To change the limit, edit ai_import_limit().
-- Replaces import_history, which is left in place but no longer used.
-- ════════════════════════════════════════════════════════════════════

begin;

create table if not exists public.ai_imports (
  id uuid primary key default gen_random_uuid(),
  coach_id uuid not null references public.profiles(id) on delete cascade,
  file_name text not null,
  status text not null default 'reading' check (status in ('reading', 'done', 'failed')),
  result jsonb,          -- what was read: see src/services/sheetImport/transcript.ts
  error text,            -- shown to the coach
  model text,
  input_tokens integer,
  output_tokens integer,
  cost_usd numeric(10, 5),
  billed boolean not null default true,  -- false when it failed before Claude did any work
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create index if not exists idx_ai_imports_coach on public.ai_imports (coach_id, created_at desc);

alter table public.ai_imports enable row level security;
revoke all on public.ai_imports from anon, authenticated;
grant select on public.ai_imports to authenticated;
grant select, update on public.ai_imports to service_role;

drop policy if exists "Coaches see their own AI imports" on public.ai_imports;
create policy "Coaches see their own AI imports"
  on public.ai_imports for select to authenticated
  using (coach_id = auth.uid());

create or replace function public.ai_import_limit()
returns integer language sql immutable set search_path = '' as $$ select 5 $$;

-- Imports used this month. A read still marked 'reading' after 10 minutes was
-- cut off (the server stops at 400 seconds), so it no longer counts.
create or replace function public.ai_imports_used(p_coach uuid)
returns integer
language sql stable security definer set search_path = ''
as $$
  select count(*)::int from public.ai_imports
  where coach_id = p_coach
    and created_at >= date_trunc('month', now() at time zone 'utc') at time zone 'utc'
    and (status = 'done' or (status = 'reading' and created_at > now() - interval '10 minutes'));
$$;

-- Takes one of the month's imports, or returns a null id when there are none left.
create or replace function public.start_ai_import(p_coach uuid, p_file_name text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_used integer;
  v_attempts integer;
  v_id uuid;
begin
  -- One at a time per coach, so two uploads at once can't both take the last one
  perform pg_advisory_xact_lock(hashtextextended('ai_import:' || p_coach::text, 0));
  v_used := public.ai_imports_used(p_coach);
  select count(*) into v_attempts from public.ai_imports
  where coach_id = p_coach and billed
    and created_at >= date_trunc('month', now() at time zone 'utc') at time zone 'utc';

  if v_used < public.ai_import_limit() and v_attempts < 15 then
    insert into public.ai_imports (coach_id, file_name) values (p_coach, p_file_name) returning id into v_id;
    v_used := v_used + 1;
  end if;
  return jsonb_build_object('id', v_id, 'used', v_used, 'limit', public.ai_import_limit());
end;
$$;

-- What the import screen shows: { used, limit } for the signed-in coach
create or replace function public.my_ai_imports()
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('used', public.ai_imports_used(auth.uid()), 'limit', public.ai_import_limit());
$$;

revoke all on function public.ai_imports_used(uuid) from public, anon, authenticated;
revoke all on function public.start_ai_import(uuid, text) from public, anon, authenticated;
revoke all on function public.my_ai_imports() from public, anon;
grant execute on function public.start_ai_import(uuid, text) to service_role;
grant execute on function public.my_ai_imports() to authenticated;

commit;
