import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  TokenCategory,
  TokenCategoryCap,
  TokenUsageBucket,
  TokenUsageDay,
  TokenUsageSummary,
} from "../shared/types.js";
import { ApiError } from "./errors.js";
import { safeLog } from "./redact.js";
import { categoryTokenBudget } from "./tokens.js";
import {
  getUserClient,
  type AuthenticatedRequest,
} from "./supabase.js";

const TOKEN_CATEGORIES: readonly TokenCategory[] = [
  "chat",
  "code",
  "analysis",
  "document",
  "image",
];

/**
 * Deliberately small defaults. The owner can raise them after applying the
 * 20261027000000_token_budgets.sql migration, but the server always enforces a
 * hard limit even when that migration is missing.
 */
export const DEFAULT_TOKEN_BUDGET = {
  daily: 30_000,
  monthly: 400_000,
} as const;

export const TOKEN_BUDGET_LIMITS = {
  daily: { min: 1_000, max: 5_000_000 },
  monthly: { min: 1_000, max: 50_000_000 },
} as const;

const CACHE_TTL_MS = 15_000;
const FALLBACK_PAGE_SIZE = 1_000;
const FALLBACK_MAX_ROWS = 20_000;

interface BudgetSettings {
  dailyBudget: number;
  monthlyBudget: number;
  editable: boolean;
}

interface UsageRow {
  category: TokenCategory;
  modelId: string;
  day: string;
  tokens: number;
  requests: number;
}

const cache = new Map<
  string,
  { at: number; summary: TokenUsageSummary }
>();

let usageRpcMissing = false;
let serviceUsageRpcMissing = false;

function clampInteger(
  value: unknown,
  fallback: number,
  min: number,
  max: number,
): number {
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(number)));
}

export function sanitizeDailyBudget(value: unknown): number {
  return clampInteger(
    value,
    DEFAULT_TOKEN_BUDGET.daily,
    TOKEN_BUDGET_LIMITS.daily.min,
    TOKEN_BUDGET_LIMITS.daily.max,
  );
}

export function sanitizeMonthlyBudget(value: unknown): number {
  return clampInteger(
    value,
    DEFAULT_TOKEN_BUDGET.monthly,
    TOKEN_BUDGET_LIMITS.monthly.min,
    TOKEN_BUDGET_LIMITS.monthly.max,
  );
}

function utcDayKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function startOfUtcMonth(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

function nextUtcDay(now: Date): Date {
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1),
  );
}

function nextUtcMonth(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
}

function normalizeCategory(value: unknown): TokenCategory {
  return TOKEN_CATEGORIES.includes(value as TokenCategory)
    ? (value as TokenCategory)
    : "chat";
}

function usageTokens(value: unknown): number {
  if (!value || typeof value !== "object") return 0;
  const usage = value as Record<string, unknown>;
  const total = Number(usage.totalTokens);
  if (Number.isFinite(total) && total > 0) return Math.floor(total);
  const prompt = Number(usage.promptTokens);
  const completion = Number(usage.completionTokens);
  const sum =
    (Number.isFinite(prompt) ? Math.max(0, prompt) : 0) +
    (Number.isFinite(completion) ? Math.max(0, completion) : 0);
  return Math.floor(sum);
}

async function readBudget(
  client: SupabaseClient,
  userId: string,
): Promise<BudgetSettings> {
  const { data, error } = await client
    .from("user_preferences")
    .select("daily_token_budget,monthly_token_budget")
    .eq("user_id", userId)
    .maybeSingle();

  if (error?.code === "42703") {
    return {
      dailyBudget: DEFAULT_TOKEN_BUDGET.daily,
      monthlyBudget: DEFAULT_TOKEN_BUDGET.monthly,
      editable: false,
    };
  }

  if (error) {
    safeLog("warn", "Could not read token budget; using defaults", {
      code: error.code,
    });
    return {
      dailyBudget: DEFAULT_TOKEN_BUDGET.daily,
      monthlyBudget: DEFAULT_TOKEN_BUDGET.monthly,
      editable: false,
    };
  }

  const row = data as {
    daily_token_budget: number | null;
    monthly_token_budget: number | null;
  } | null;

  return {
    dailyBudget: sanitizeDailyBudget(row?.daily_token_budget),
    monthlyBudget: sanitizeMonthlyBudget(row?.monthly_token_budget),
    editable: true,
  };
}

function mapUsageRows(data: unknown): UsageRow[] {
  return ((data ?? []) as Array<Record<string, unknown>>).map((row) => ({
    category: normalizeCategory(row.category),
    modelId:
      typeof row.model_id === "string" && row.model_id
        ? row.model_id
        : "unknown",
    day: typeof row.day === "string" ? row.day.slice(0, 10) : "",
    tokens: Math.max(0, Math.floor(Number(row.tokens) || 0)),
    requests: Math.max(0, Math.floor(Number(row.requests) || 0)),
  }));
}

async function readRowsFromRpc(
  client: SupabaseClient,
  since: string,
): Promise<UsageRow[] | null> {
  if (usageRpcMissing) return null;

  const { data, error } = await client.rpc("token_usage_summary", {
    p_since: since,
  });

  if (error) {
    // PGRST202 = function not found. Fall back quietly and remember it so the
    // missing migration does not add a failed RPC to every chat request.
    if (error.code === "PGRST202" || /could not find the function/i.test(error.message)) {
      usageRpcMissing = true;
    } else {
      safeLog("warn", "Token usage RPC failed; using fallback", {
        code: error.code,
      });
    }
    return null;
  }

  return mapUsageRows(data);
}

/**
 * Service-role variant for guest chats. The normal RPC relies on auth.uid(),
 * which is null when called with the service role, so this variant takes an
 * explicit owner id. The SQL function is granted to service_role only.
 */
async function readRowsFromServiceRpc(
  client: SupabaseClient,
  userId: string,
  since: string,
): Promise<UsageRow[] | null> {
  if (serviceUsageRpcMissing) return null;

  const { data, error } = await client.rpc("token_usage_summary_for_user", {
    p_user_id: userId,
    p_since: since,
  });

  if (error) {
    if (error.code === "PGRST202" || /could not find the function/i.test(error.message)) {
      serviceUsageRpcMissing = true;
    } else {
      safeLog("warn", "Service token usage RPC failed; using fallback", {
        code: error.code,
      });
    }
    return null;
  }

  return mapUsageRows(data);
}

async function readRowsFromMessages(
  client: SupabaseClient,
  userId: string,
  since: string,
): Promise<UsageRow[]> {
  const rows: UsageRow[] = [];

  for (
    let offset = 0;
    offset < FALLBACK_MAX_ROWS;
    offset += FALLBACK_PAGE_SIZE
  ) {
    const loadPage = (select: string) =>
      client
        .from("messages")
        .select(select)
        .eq("user_id", userId)
        .eq("role", "assistant")
        .gte("created_at", since)
        .order("created_at", { ascending: false })
        .range(offset, offset + FALLBACK_PAGE_SIZE - 1);

    // PostgREST can project one JSON key, which keeps the fallback small. If a
    // very old PostgREST rejects the projection, retry without category rather
    // than loading the whole metadata object for thousands of rows.
    let result = await loadPage(
      "usage,created_at,model_id,provider_metadata->>category",
    );
    if (result.error) {
      result = await loadPage("usage,created_at,model_id");
    }

    if (result.error) {
      safeLog("warn", "Could not aggregate token usage", {
        code: result.error.code,
      });
      break;
    }

    const page = (result.data ?? []) as unknown as Array<{
      usage: unknown;
      created_at: string;
      model_id: string | null;
      category?: string | null;
    }>;

    for (const row of page) {
      const tokens = usageTokens(row.usage);
      if (tokens <= 0) continue;
      rows.push({
        category: normalizeCategory(row.category),
        modelId: row.model_id || "unknown",
        day: row.created_at.slice(0, 10),
        tokens,
        requests: 1,
      });
    }

    if (page.length < FALLBACK_PAGE_SIZE) break;
  }

  return rows;
}

function summarize(
  rows: UsageRow[],
  budget: BudgetSettings,
  now: Date,
): TokenUsageSummary {
  const today = utcDayKey(now);
  const monthKey = utcDayKey(startOfUtcMonth(now));
  const categoryTotals = new Map<string, TokenUsageBucket>();
  const modelTotals = new Map<string, TokenUsageBucket>();
  const dayTotals = new Map<string, TokenUsageBucket>();

  for (const category of TOKEN_CATEGORIES) {
    categoryTotals.set(category, {
      key: category,
      tokens: 0,
      requests: 0,
    });
  }

  let todayTokens = 0;
  let todayRequests = 0;
  let monthTokens = 0;
  let monthRequests = 0;

  for (const row of rows) {
    const day = dayTotals.get(row.day) ?? {
      key: row.day,
      tokens: 0,
      requests: 0,
    };
    day.tokens += row.tokens;
    day.requests += row.requests;
    dayTotals.set(row.day, day);

    // The query may reach a few days into the previous month so the 7-day
    // chart is complete at the start of a month. Month/category totals still
    // only count the current UTC month.
    if (row.day < monthKey) continue;

    const category = categoryTotals.get(row.category);
    if (category) {
      category.tokens += row.tokens;
      category.requests += row.requests;
    } else {
      categoryTotals.set(row.category, {
        key: row.category,
        tokens: row.tokens,
        requests: row.requests,
      });
    }

    const model = modelTotals.get(row.modelId) ?? {
      key: row.modelId,
      tokens: 0,
      requests: 0,
    };
    model.tokens += row.tokens;
    model.requests += row.requests;
    modelTotals.set(row.modelId, model);

    monthTokens += row.tokens;
    monthRequests += row.requests;
    if (row.day === today) {
      todayTokens += row.tokens;
      todayRequests += row.requests;
    }
  }

  const daily: TokenUsageDay[] = [];
  for (let offset = 6; offset >= 0; offset -= 1) {
    const date = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - offset),
    );
    const key = utcDayKey(date);
    const bucket = dayTotals.get(key);
    daily.push({
      date: key,
      tokens: bucket?.tokens ?? 0,
      requests: bucket?.requests ?? 0,
    });
  }

  const categoryCaps: TokenCategoryCap[] = TOKEN_CATEGORIES.map((category) => {
    const cap = categoryTokenBudget(category, "max");
    return {
      category,
      historyTokens: cap.historyTokens,
      maxOutputTokens: cap.maxOutputTokens,
    };
  });

  return {
    todayTokens,
    monthTokens,
    todayRequests,
    monthRequests,
    dailyBudget: budget.dailyBudget,
    monthlyBudget: budget.monthlyBudget,
    budgetEditable: budget.editable,
    categories: [...categoryTotals.values()].sort(
      (a, b) => b.tokens - a.tokens,
    ),
    models: [...modelTotals.values()]
      .sort((a, b) => b.tokens - a.tokens)
      .slice(0, 12),
    daily,
    categoryCaps,
    resetAt: {
      daily: nextUtcDay(now).toISOString(),
      monthly: nextUtcMonth(now).toISOString(),
    },
    generatedAt: now.toISOString(),
  };
}

export interface TokenUsageOptions {
  fresh?: boolean;
  /** Use the service-role RPC with an explicit user id (guest chats). */
  serviceRole?: boolean;
}

export async function getTokenUsageSummaryForClient(
  client: SupabaseClient,
  userId: string,
  options: TokenUsageOptions = {},
): Promise<TokenUsageSummary> {
  const cached = cache.get(userId);
  if (!options.fresh && cached && Date.now() - cached.at < CACHE_TTL_MS) {
    return cached.summary;
  }

  const now = new Date();
  const monthStart = startOfUtcMonth(now);
  const weekStart = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 6),
  );
  const since = (weekStart < monthStart ? weekStart : monthStart).toISOString();
  const budget = await readBudget(client, userId);
  const rows = options.serviceRole
    ? (await readRowsFromServiceRpc(client, userId, since)) ??
      (await readRowsFromMessages(client, userId, since))
    : (await readRowsFromRpc(client, since)) ??
      (await readRowsFromMessages(client, userId, since));
  const summary = summarize(rows, budget, now);
  cache.set(userId, { at: Date.now(), summary });
  return summary;
}

export async function getTokenUsageSummary(
  auth: AuthenticatedRequest,
  options: TokenUsageOptions = {},
): Promise<TokenUsageSummary> {
  return getTokenUsageSummaryForClient(
    getUserClient(auth.accessToken),
    auth.user.id,
    options,
  );
}

export function invalidateTokenUsage(userId: string): void {
  cache.delete(userId);
}

export function tokenBudgetRetrySeconds(resetAt: string): number {
  const milliseconds = new Date(resetAt).getTime() - Date.now();
  return Math.max(1, Math.ceil(milliseconds / 1000));
}

/**
 * Checks the budget before any message row is written. `projectedTokens` is a
 * conservative estimate (full history budget + output cap + newest content),
 * so a single request can never silently blow past the daily limit.
 */
export function assertWithinTokenBudget(
  summary: TokenUsageSummary,
  projectedTokens: number,
): void {
  if (summary.todayTokens >= summary.dailyBudget) {
    throw new ApiError(
      429,
      "token_budget_exceeded",
      "Budget token harian sudah habis. Tunggu reset, naikkan budget di Settings, atau gunakan model yang lebih murah.",
      true,
      tokenBudgetRetrySeconds(summary.resetAt.daily),
    );
  }

  if (summary.monthTokens >= summary.monthlyBudget) {
    throw new ApiError(
      429,
      "token_budget_exceeded",
      "Budget token bulanan sudah habis. Tunggu reset atau naikkan budget di Settings.",
      true,
      tokenBudgetRetrySeconds(summary.resetAt.monthly),
    );
  }

  const projected = Math.max(0, Math.ceil(projectedTokens));
  if (summary.todayTokens + projected > summary.dailyBudget) {
    const remaining = Math.max(0, summary.dailyBudget - summary.todayTokens);
    throw new ApiError(
      429,
      "token_budget_exceeded",
      `Sisa budget hari ini ${remaining.toLocaleString("id-ID")} token, sedangkan permintaan ini bisa memakai hingga ${projected.toLocaleString("id-ID")} token. Perkecil pesan/lampiran, pilih kategori yang lebih hemat, atau naikkan budget.`,
      true,
      tokenBudgetRetrySeconds(summary.resetAt.daily),
    );
  }

  if (summary.monthTokens + projected > summary.monthlyBudget) {
    const remaining = Math.max(0, summary.monthlyBudget - summary.monthTokens);
    throw new ApiError(
      429,
      "token_budget_exceeded",
      `Sisa budget bulan ini ${remaining.toLocaleString("id-ID")} token. Perkecil permintaan atau naikkan budget di Settings.`,
      true,
      tokenBudgetRetrySeconds(summary.resetAt.monthly),
    );
  }
}
