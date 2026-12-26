-- AKTO AI token budgets + fast usage aggregation
-- Additive migration. Apply after 20261025000000_chat_attachments.sql.
--
-- The server enforces a hard daily/monthly budget even before this migration is
-- applied (it falls back to 30k/day and 400k/month). Applying the migration
-- lets the owner raise or lower those limits in Settings.

alter table public.user_preferences
  add column if not exists daily_token_budget integer not null default 30000;

alter table public.user_preferences
  add column if not exists monthly_token_budget integer not null default 400000;

alter table public.user_preferences
  drop constraint if exists user_preferences_daily_token_budget_check;

alter table public.user_preferences
  add constraint user_preferences_daily_token_budget_check
  check (daily_token_budget between 1000 and 5000000);

alter table public.user_preferences
  drop constraint if exists user_preferences_monthly_token_budget_check;

alter table public.user_preferences
  add constraint user_preferences_monthly_token_budget_check
  check (monthly_token_budget between 1000 and 50000000);

alter table public.user_preferences
  drop constraint if exists user_preferences_budget_order_check;

alter table public.user_preferences
  add constraint user_preferences_budget_order_check
  check (daily_token_budget <= monthly_token_budget);

-- ---------------------------------------------------------------------------
-- Aggregated usage for the owner's dashboard and the pre-flight budget guard.
--
-- SECURITY INVOKER means RLS on public.messages still applies. The explicit
-- auth.uid() filter is defence in depth, not a replacement for RLS.
-- ---------------------------------------------------------------------------
create or replace function public.token_usage_summary(p_since timestamptz)
returns table (
  category text,
  model_id text,
  day date,
  tokens bigint,
  requests bigint
)
language sql
stable
security invoker
set search_path = public
as $$
  select
    coalesce(nullif(m.provider_metadata->>'category', ''), 'chat') as category,
    coalesce(nullif(m.model_id, ''), 'unknown') as model_id,
    (m.created_at at time zone 'utc')::date as day,
    sum(
      coalesce(
        nullif((m.usage->>'totalTokens')::numeric, 0),
        coalesce((m.usage->>'promptTokens')::numeric, 0)
          + coalesce((m.usage->>'completionTokens')::numeric, 0)
      )
    )::bigint as tokens,
    count(*)::bigint as requests
  from public.messages m
  where m.user_id = auth.uid()
    and m.role = 'assistant'
    and m.created_at >= p_since
    and m.usage is not null
  group by 1, 2, 3
$$;

revoke all on function public.token_usage_summary(timestamptz) from public, anon;
grant execute on function public.token_usage_summary(timestamptz) to authenticated;
