-- AKTO AI password-only owner authentication
-- Additive migration. Apply after 20261022000000_initial_schema.sql.
--
-- The owner still authenticates to Supabase internally, so all existing RLS
-- policies, foreign keys, and data continue to work. The password entered in
-- the browser is verified by the server against a scrypt hash stored here.

create extension if not exists pgcrypto;

-- Supabase no longer grants new public tables to the Data API roles by
-- default, so grant them explicitly. RLS still restricts anon/authenticated.
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
grant all on all tables in schema public to anon, authenticated, service_role;
grant all on all sequences in schema public to anon, authenticated, service_role;
grant all on all functions in schema public to anon, authenticated, service_role;

-- Server-only tables never get anon/authenticated grants.
revoke all on public.owner_credentials from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Owner password verifier and encrypted internal Supabase password.
--
-- This table is server-only. RLS is enabled and no policies/grant are created,
-- so anon and authenticated clients can never read the verifier or the
-- encrypted internal credential. The service role (API) bypasses RLS.
-- ---------------------------------------------------------------------------
create table if not exists public.owner_credentials (
  user_id uuid primary key references auth.users(id) on delete cascade,
  password_hash text not null,
  internal_password_encrypted text not null,
  password_changed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.owner_credentials enable row level security;
revoke all on public.owner_credentials from anon, authenticated, public;

drop trigger if exists owner_credentials_set_updated_at on public.owner_credentials;
create trigger owner_credentials_set_updated_at
  before update on public.owner_credentials
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Opaque server-side sessions.
--
-- The browser receives a random token in an HttpOnly cookie. Only its SHA-256
-- hash is stored here. The Supabase access/refresh tokens are encrypted with
-- AES-256-GCM using CREDENTIAL_ENCRYPTION_KEY and never exposed as long-lived
-- browser-readable credentials.
-- ---------------------------------------------------------------------------
create table if not exists public.owner_sessions (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  access_token_encrypted text not null,
  refresh_token_encrypted text not null,
  access_expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  last_used_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz
);

create index if not exists owner_sessions_user_idx
  on public.owner_sessions(user_id);
create index if not exists owner_sessions_expires_idx
  on public.owner_sessions(expires_at);

alter table public.owner_sessions enable row level security;
revoke all on public.owner_sessions from anon, authenticated, public;

-- ---------------------------------------------------------------------------
-- Brute-force throttling. Only a SHA-256 hash of the client address is stored;
-- raw IP addresses are never written to the database or logs.
-- ---------------------------------------------------------------------------
create table if not exists public.login_attempts (
  id bigserial primary key,
  ip_hash text not null,
  attempted_at timestamptz not null default now(),
  succeeded boolean not null default false
);

create index if not exists login_attempts_ip_time_idx
  on public.login_attempts(ip_hash, attempted_at desc);
create index if not exists login_attempts_time_idx
  on public.login_attempts(attempted_at desc);

alter table public.login_attempts enable row level security;
revoke all on public.login_attempts from anon, authenticated, public;

-- ---------------------------------------------------------------------------
-- Helpful for diagnostics without exposing secrets.
-- ---------------------------------------------------------------------------
comment on table public.owner_credentials is
  'Server-only scrypt verifier for the AKTO password-only login.';
comment on table public.owner_sessions is
  'Server-only opaque sessions; Supabase tokens are AES-256-GCM encrypted.';
comment on table public.login_attempts is
  'Server-only login throttling records keyed by hashed client address.';
