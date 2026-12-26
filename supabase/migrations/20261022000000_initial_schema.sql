-- AKTO AI initial schema
-- Run in the Supabase SQL editor or with `supabase db push`.
-- This migration is additive. It does not delete existing data.

create extension if not exists pgcrypto;
create extension if not exists pg_trgm;

-- ---------------------------------------------------------------------------
-- Shared trigger
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Profiles
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'Owner'
    check (char_length(display_name) between 1 and 80),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

drop policy if exists "profiles_select_own" on public.profiles;
drop policy if exists "profiles_insert_own" on public.profiles;
drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_select_own" on public.profiles
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "profiles_insert_own" on public.profiles
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "profiles_update_own" on public.profiles
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

revoke all on public.profiles from anon;
grant select, insert, update on public.profiles to authenticated;

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Provider configurations (server-only; no authenticated table policies)
-- API keys are AES-256-GCM ciphertext created by the server.
-- ---------------------------------------------------------------------------
create table if not exists public.provider_configs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 2 and 60),
  type text not null check (type in (
    'openrouter', 'openai', 'openai-compatible', 'anthropic', 'google'
  )),
  base_url text,
  encrypted_api_key text not null,
  api_key_hint text,
  encryption_key_fingerprint text,
  default_model text check (default_model is null or char_length(default_model) <= 200),
  manual_models text[] not null default '{}',
  supports_reasoning boolean not null default false,
  models_cache jsonb not null default '[]'::jsonb
    check (jsonb_typeof(models_cache) = 'array'),
  models_cached_at timestamptz,
  enabled boolean not null default true,
  last_test_status text check (last_test_status is null or last_test_status in (
    'connected', 'invalid_credentials', 'invalid_endpoint',
    'provider_unavailable', 'model_unavailable', 'rate_limited',
    'configuration_incomplete', 'inconclusive'
  )),
  last_tested_at timestamptz,
  config jsonb not null default '{}'::jsonb
    check (jsonb_typeof(config) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists provider_configs_user_id_idx
  on public.provider_configs(user_id);

alter table public.provider_configs enable row level security;
revoke all on public.provider_configs from anon, authenticated;

drop trigger if exists provider_configs_set_updated_at on public.provider_configs;
create trigger provider_configs_set_updated_at
  before update on public.provider_configs
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Conversations
-- ---------------------------------------------------------------------------
create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default 'New conversation'
    check (char_length(title) between 1 and 200),
  provider_id uuid references public.provider_configs(id) on delete set null,
  model_id text check (model_id is null or char_length(model_id) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists conversations_user_updated_idx
  on public.conversations(user_id, updated_at desc);
create index if not exists conversations_title_trgm_idx
  on public.conversations using gin (title gin_trgm_ops);
create index if not exists conversations_provider_idx
  on public.conversations(provider_id);

alter table public.conversations enable row level security;
revoke all on public.conversations from anon;
grant select, insert, update, delete on public.conversations to authenticated;

drop policy if exists "conversations_select_own" on public.conversations;
drop policy if exists "conversations_insert_own" on public.conversations;
drop policy if exists "conversations_update_own" on public.conversations;
drop policy if exists "conversations_delete_own" on public.conversations;
create policy "conversations_select_own" on public.conversations
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "conversations_insert_own" on public.conversations
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "conversations_update_own" on public.conversations
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "conversations_delete_own" on public.conversations
  for delete to authenticated using ((select auth.uid()) = user_id);

drop trigger if exists conversations_set_updated_at on public.conversations;
create trigger conversations_set_updated_at
  before update on public.conversations
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Messages
-- ---------------------------------------------------------------------------
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('user', 'assistant', 'system')),
  content text not null default '' check (char_length(content) <= 500000),
  status text not null default 'complete'
    check (status in ('pending', 'complete', 'failed', 'interrupted')),
  provider_id uuid references public.provider_configs(id) on delete set null,
  model_id text check (model_id is null or char_length(model_id) <= 200),
  provider_metadata jsonb,
  usage jsonb,
  error_message text check (error_message is null or char_length(error_message) <= 2000),
  client_request_id uuid,
  created_at timestamptz not null default now()
);

create index if not exists messages_conversation_created_idx
  on public.messages(conversation_id, created_at asc);
create index if not exists messages_user_idx
  on public.messages(user_id, created_at desc);
create index if not exists messages_content_trgm_idx
  on public.messages using gin (content gin_trgm_ops);
create unique index if not exists messages_request_role_unique
  on public.messages(conversation_id, role, client_request_id)
  where client_request_id is not null;

alter table public.messages enable row level security;
revoke all on public.messages from anon;
grant select, insert, update, delete on public.messages to authenticated;

drop policy if exists "messages_select_own" on public.messages;
drop policy if exists "messages_insert_own" on public.messages;
drop policy if exists "messages_update_own" on public.messages;
drop policy if exists "messages_delete_own" on public.messages;
create policy "messages_select_own" on public.messages
  for select to authenticated
  using (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.conversations c
      where c.id = conversation_id and c.user_id = (select auth.uid())
    )
  );
create policy "messages_insert_own" on public.messages
  for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.conversations c
      where c.id = conversation_id and c.user_id = (select auth.uid())
    )
  );
create policy "messages_update_own" on public.messages
  for update to authenticated
  using (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.conversations c
      where c.id = conversation_id and c.user_id = (select auth.uid())
    )
  )
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.conversations c
      where c.id = conversation_id and c.user_id = (select auth.uid())
    )
  );
create policy "messages_delete_own" on public.messages
  for delete to authenticated
  using (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.conversations c
      where c.id = conversation_id and c.user_id = (select auth.uid())
    )
  );

-- ---------------------------------------------------------------------------
-- User preferences
-- ---------------------------------------------------------------------------
create table if not exists public.user_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  default_provider_id uuid references public.provider_configs(id) on delete set null,
  default_model_id text check (default_model_id is null or char_length(default_model_id) <= 200),
  reasoning_preset text not null default 'high'
    check (reasoning_preset in ('low', 'high', 'max')),
  theme text not null default 'dark' check (theme in ('dark', 'oled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.user_preferences enable row level security;
revoke all on public.user_preferences from anon;
grant select, insert, update on public.user_preferences to authenticated;

drop policy if exists "preferences_select_own" on public.user_preferences;
drop policy if exists "preferences_insert_own" on public.user_preferences;
drop policy if exists "preferences_update_own" on public.user_preferences;
create policy "preferences_select_own" on public.user_preferences
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "preferences_insert_own" on public.user_preferences
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "preferences_update_own" on public.user_preferences
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop trigger if exists user_preferences_set_updated_at on public.user_preferences;
create trigger user_preferences_set_updated_at
  before update on public.user_preferences
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Automatically provision profile/preferences for the owner account.
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles(user_id, display_name)
  values (
    new.id,
    coalesce(
      nullif(new.raw_user_meta_data->>'display_name', ''),
      split_part(coalesce(new.email, 'Owner'), '@', 1),
      'Owner'
    )
  )
  on conflict (user_id) do nothing;

  insert into public.user_preferences(user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  return new;
end;
$$;

revoke all on function public.handle_new_user() from public;
revoke all on function public.handle_new_user() from anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Conversation search across titles and message content.
-- SECURITY INVOKER means RLS still applies.
-- ---------------------------------------------------------------------------
create or replace function public.search_conversations(
  p_query text,
  p_limit integer default 25,
  p_offset integer default 0
)
returns table (
  id uuid,
  title text,
  provider_id uuid,
  model_id text,
  created_at timestamptz,
  updated_at timestamptz,
  snippet text,
  rank real
)
language sql
stable
security invoker
set search_path = public
as $$
  with params as (
    select
      '%' || replace(replace(replace(coalesce(p_query, ''), '\', '\\'), '%', '\%'), '_', '\_') || '%' as pattern,
      trim(coalesce(p_query, '')) as term
  )
  select
    c.id,
    c.title,
    c.provider_id,
    c.model_id,
    c.created_at,
    c.updated_at,
    (
      select left(m.content, 220)
      from public.messages m, params
      where m.conversation_id = c.id
        and m.content ilike params.pattern
      order by m.created_at desc
      limit 1
    ) as snippet,
    case
      when c.title ilike (select pattern from params) then 1.0::real
      else 0.0::real
    end as rank
  from public.conversations c, params
  where c.user_id = (select auth.uid())
    and (select term from params) <> ''
    and (
      c.title ilike params.pattern
      or exists (
        select 1
        from public.messages m
        where m.conversation_id = c.id
          and m.content ilike params.pattern
      )
    )
  order by rank desc, c.updated_at desc
  limit least(greatest(coalesce(p_limit, 25), 1), 50)
  offset greatest(coalesce(p_offset, 0), 0);
$$;

revoke all on function public.search_conversations(text, integer, integer) from public;
revoke all on function public.search_conversations(text, integer, integer) from anon;
grant execute on function public.search_conversations(text, integer, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- Touch conversation activity when a message is created.
-- ---------------------------------------------------------------------------
create or replace function public.touch_conversation_on_message()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.conversations
  set updated_at = now()
  where id = new.conversation_id and user_id = new.user_id;
  return new;
end;
$$;

revoke all on function public.touch_conversation_on_message() from public;
revoke all on function public.touch_conversation_on_message() from anon, authenticated;

drop trigger if exists messages_touch_conversation on public.messages;
create trigger messages_touch_conversation
  after insert on public.messages
  for each row execute function public.touch_conversation_on_message();
