-- AKTO AI guest links
-- Additive migration. Apply after 20261027000000_token_budgets.sql.
--
-- Guest links are server-mediated. The guest browser never receives a Supabase
-- token, provider key, or owner credential. Guest messages are stored under the
-- owner's user_id so they count against the owner's existing hard token budget.
--
-- These tables are intentionally service-role only. The owner API enforces
-- owner_id scoping; no anon/authenticated policy exists on them.

-- ---------------------------------------------------------------------------
-- Conversation origin. Guest conversations are hidden from the owner sidebar
-- and search results, but remain owner-owned rows so RLS and budget accounting
-- keep working.
-- ---------------------------------------------------------------------------
alter table public.conversations
  add column if not exists guest_link_id uuid;

create unique index if not exists conversations_guest_link_unique_idx
  on public.conversations(guest_link_id)
  where guest_link_id is not null;

-- ---------------------------------------------------------------------------
-- Guest links
-- ---------------------------------------------------------------------------
create table if not exists public.guest_links (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  -- SHA-256 of the URL token. The URL token itself is only shown to the owner
  -- and is kept encrypted for later "copy link" requests.
  token_hash text not null unique check (char_length(token_hash) = 64),
  token_encrypted text not null,
  token_key_fingerprint text not null,
  -- scrypt hash of the per-guest password. Never returned to any client.
  password_hash text not null,
  provider_config_id uuid not null references public.provider_configs(id) on delete cascade,
  model_id text not null check (char_length(model_id) between 1 and 200),
  token_category text not null default 'chat'
    check (token_category in ('chat', 'code', 'analysis', 'document', 'image')),
  max_total_messages integer not null default 50
    check (max_total_messages between 1 and 1000),
  max_daily_messages integer not null default 20
    check (max_daily_messages between 1 and 200),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  last_used_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint guest_links_daily_within_total
    check (max_daily_messages <= max_total_messages)
);

create index if not exists guest_links_owner_created_idx
  on public.guest_links(owner_id, created_at desc);

create index if not exists guest_links_expiry_idx
  on public.guest_links(expires_at)
  where revoked_at is null;

alter table public.guest_links enable row level security;
revoke all on public.guest_links from public, anon, authenticated;
grant all on public.guest_links to service_role;

drop trigger if exists guest_links_set_updated_at on public.guest_links;
create trigger guest_links_set_updated_at
  before update on public.guest_links
  for each row execute function public.set_updated_at();

comment on table public.guest_links is
  'Owner-created expiring guest links. Service-role access only.';

-- The guest conversation must be deleted with its link. The column is added
-- before guest_links exists, so the FK is added here after the table.
alter table public.conversations
  drop constraint if exists conversations_guest_link_fk;
alter table public.conversations
  add constraint conversations_guest_link_fk
  foreign key (guest_link_id) references public.guest_links(id) on delete cascade;

-- ---------------------------------------------------------------------------
-- Guest sessions (one per logged-in guest device)
-- ---------------------------------------------------------------------------
create table if not exists public.guest_sessions (
  id uuid primary key default gen_random_uuid(),
  link_id uuid not null references public.guest_links(id) on delete cascade,
  token_hash text not null unique check (char_length(token_hash) = 64),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  last_seen_at timestamptz not null default now(),
  revoked_at timestamptz
);

create index if not exists guest_sessions_link_idx
  on public.guest_sessions(link_id);
create index if not exists guest_sessions_expiry_idx
  on public.guest_sessions(expires_at);

alter table public.guest_sessions enable row level security;
revoke all on public.guest_sessions from public, anon, authenticated;
grant all on public.guest_sessions to service_role;

comment on table public.guest_sessions is
  'Hashed guest session cookies. Service-role access only.';

-- ---------------------------------------------------------------------------
-- Maximum five active links per owner. Enforced in the database so two
-- simultaneous create requests cannot exceed the limit.
-- ---------------------------------------------------------------------------
create or replace function public.enforce_guest_link_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  active_count integer;
begin
  if new.revoked_at is not null or new.expires_at <= now() then
    return new;
  end if;

  select count(*) into active_count
  from public.guest_links
  where owner_id = new.owner_id
    and revoked_at is null
    and expires_at > now()
    and id <> new.id;

  if active_count >= 5 then
    raise exception 'guest_link_limit' using errcode = 'P0001';
  end if;

  return new;
end;
$$;

revoke all on function public.enforce_guest_link_limit() from public, anon, authenticated;

drop trigger if exists guest_links_enforce_limit on public.guest_links;
create trigger guest_links_enforce_limit
  before insert or update of owner_id, revoked_at, expires_at
  on public.guest_links
  for each row execute function public.enforce_guest_link_limit();

-- ---------------------------------------------------------------------------
-- Guest message quota. Counts user turns only. This closes the race between a
-- quota check and the message insert.
-- ---------------------------------------------------------------------------
create or replace function public.enforce_guest_message_quota()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  link public.guest_links%rowtype;
  total_count integer;
  daily_count integer;
begin
  if new.role <> 'user' then
    return new;
  end if;

  select gl.* into link
  from public.guest_links gl
  join public.conversations c on c.guest_link_id = gl.id
  where c.id = new.conversation_id;

  if not found then
    return new;
  end if;

  if link.revoked_at is not null or link.expires_at <= now() then
    raise exception 'guest_link_inactive' using errcode = 'P0001';
  end if;

  select count(*) into total_count
  from public.messages m
  where m.conversation_id = new.conversation_id
    and m.role = 'user';

  select count(*) into daily_count
  from public.messages m
  where m.conversation_id = new.conversation_id
    and m.role = 'user'
    and m.created_at >= date_trunc('day', now());

  if total_count >= link.max_total_messages then
    raise exception 'guest_quota_total' using errcode = 'P0001';
  end if;

  if daily_count >= link.max_daily_messages then
    raise exception 'guest_quota_daily' using errcode = 'P0001';
  end if;

  return new;
end;
$$;

revoke all on function public.enforce_guest_message_quota() from public, anon, authenticated;

drop trigger if exists messages_enforce_guest_quota on public.messages;
create trigger messages_enforce_guest_quota
  before insert on public.messages
  for each row execute function public.enforce_guest_message_quota();

-- ---------------------------------------------------------------------------
-- Owner-facing usage counts for the guest link list. SECURITY INVOKER keeps
-- the existing owner RLS policies in force.
-- ---------------------------------------------------------------------------
create or replace function public.guest_link_usage()
returns table (
  link_id uuid,
  total_messages bigint,
  today_messages bigint
)
language sql
stable
security invoker
set search_path = public
as $$
  select
    c.guest_link_id as link_id,
    count(m.id) filter (where m.role = 'user')::bigint as total_messages,
    count(m.id) filter (
      where m.role = 'user' and m.created_at >= date_trunc('day', now())
    )::bigint as today_messages
  from public.conversations c
  join public.messages m on m.conversation_id = c.id
  where c.user_id = (select auth.uid())
    and c.guest_link_id is not null
  group by c.guest_link_id
$$;

revoke all on function public.guest_link_usage() from public, anon;
grant execute on function public.guest_link_usage() to authenticated;

-- ---------------------------------------------------------------------------
-- Service-role token aggregation by explicit owner id. The normal RPC uses
-- auth.uid(); the guest API runs under the service role, where auth.uid() is
-- null. This function is never granted to authenticated/anon.
-- ---------------------------------------------------------------------------
create or replace function public.token_usage_summary_for_user(
  p_user_id uuid,
  p_since timestamptz
)
returns table (
  category text,
  model_id text,
  day date,
  tokens bigint,
  requests bigint
)
language sql
stable
security definer
set search_path = public
as $$
  select
    coalesce(nullif(m.provider_metadata->>'category', ''), 'chat') as category,
    coalesce(nullif(m.model_id, ''), 'unknown') as model_id,
    (m.created_at at time zone 'utc')::date as day,
    sum(
      coalesce(
        nullif((m.usage->>'totalTokens')::numeric, 0),
        coalesce((m.usage->>'promptTokens')::numeric, 0) +
          coalesce((m.usage->>'completionTokens')::numeric, 0)
      )
    )::bigint as tokens,
    count(*)::bigint as requests
  from public.messages m
  where m.user_id = p_user_id
    and m.role = 'assistant'
    and m.usage is not null
    and m.created_at >= p_since
  group by 1, 2, 3
$$;

revoke all on function public.token_usage_summary_for_user(uuid, timestamptz)
  from public, anon, authenticated;
grant execute on function public.token_usage_summary_for_user(uuid, timestamptz)
  to service_role;

-- ---------------------------------------------------------------------------
-- Keep guest conversations out of owner search results. The list query also
-- filters, but search must not reveal guest chat titles/content mixed into the
-- owner's own search results.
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
    and c.guest_link_id is null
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

revoke all on function public.search_conversations(text, integer, integer) from public, anon;
grant execute on function public.search_conversations(text, integer, integer) to authenticated;
