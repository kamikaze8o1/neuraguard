-- NeuraGuard SaaS schema. Apply in Supabase SQL editor or via CLI.
-- RLS is mandatory: every table is tenant-scoped.

create extension if not exists "pgcrypto";

create table if not exists public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  owner_user_id uuid not null references auth.users(id) on delete cascade,
  plan text not null default 'free' check (plan in ('free', 'pro', 'enterprise')),
  stripe_customer_id text,
  created_at timestamptz not null default now()
);

create table if not exists public.workspace_members (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'owner' check (role in ('owner', 'admin', 'member')),
  primary key (workspace_id, user_id)
);

create table if not exists public.api_keys (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null,
  key_hash text not null unique,
  prefix text not null,
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);

create table if not exists public.usage_daily (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  day date not null,
  frames integer not null default 0,
  decoder_jobs integer not null default 0,
  exports integer not null default 0,
  api_requests integer not null default 0,
  primary key (workspace_id, day)
);

create table if not exists public.forensic_sessions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  title text not null,
  content_hash text not null unique,
  kind text not null,
  payload jsonb not null,
  share_public boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;
alter table public.api_keys enable row level security;
alter table public.usage_daily enable row level security;
alter table public.forensic_sessions enable row level security;

create policy workspaces_member_select on public.workspaces
  for select to authenticated
  using (
    exists (
      select 1 from public.workspace_members m
      where m.workspace_id = workspaces.id and m.user_id = (select auth.uid())
    )
  );

create policy workspace_members_self on public.workspace_members
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy api_keys_member_all on public.api_keys
  for all to authenticated
  using (
    exists (
      select 1 from public.workspace_members m
      where m.workspace_id = api_keys.workspace_id and m.user_id = (select auth.uid())
    )
  )
  with check (
    exists (
      select 1 from public.workspace_members m
      where m.workspace_id = api_keys.workspace_id and m.user_id = (select auth.uid())
    )
  );

create policy usage_member_select on public.usage_daily
  for select to authenticated
  using (
    exists (
      select 1 from public.workspace_members m
      where m.workspace_id = usage_daily.workspace_id and m.user_id = (select auth.uid())
    )
  );

create policy sessions_member_all on public.forensic_sessions
  for all to authenticated
  using (
    exists (
      select 1 from public.workspace_members m
      where m.workspace_id = forensic_sessions.workspace_id and m.user_id = (select auth.uid())
    )
  )
  with check (
    exists (
      select 1 from public.workspace_members m
      where m.workspace_id = forensic_sessions.workspace_id and m.user_id = (select auth.uid())
    )
  );

create policy sessions_public_verify on public.forensic_sessions
  for select to anon
  using (share_public = true);
