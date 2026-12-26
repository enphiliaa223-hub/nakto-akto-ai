import type {
  BackgroundStyle,
  Conversation,
  Message,
  MessageAttachment,
  MessageUsage,
  ReasoningPreset,
  SearchConversationResult,
  UserPreferences,
} from "../../shared/types";
import { ApiClientError } from "./errors";
import { requireSupabase } from "./supabase";
import {
  DEFAULT_TOKEN_BUDGET,
  clampBudget,
} from "./token-budget";

interface ConversationRow {
  id: string;
  title: string;
  provider_id: string | null;
  model_id: string | null;
  created_at: string;
  updated_at: string;
}

interface MessageRow {
  id: string;
  conversation_id: string;
  role: "user" | "assistant" | "system";
  content: string;
  status: "pending" | "complete" | "failed" | "interrupted";
  provider_id: string | null;
  model_id: string | null;
  provider_metadata: Record<string, unknown> | null;
  usage: MessageUsage | null;
  error_message: string | null;
  attachments: MessageAttachment[] | null;
  created_at: string;
}

interface PreferenceRow {
  default_provider_id: string | null;
  default_model_id: string | null;
  reasoning_preset: ReasoningPreset;
  theme: "dark" | "oled";
  background_style: BackgroundStyle | null;
  background_path: string | null;
  background_updated_at: string | null;
  daily_token_budget?: number | null;
  monthly_token_budget?: number | null;
}

function dbError(message: string, error: { message?: string; code?: string } | null) {
  return new ApiClientError(message, {
    code: error?.code ?? "database_error",
    status: 500,
  });
}

export function mapConversation(row: ConversationRow): Conversation {
  return {
    id: row.id,
    title: row.title,
    providerId: row.provider_id,
    modelId: row.model_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapMessageRow(row: MessageRow): Message {
  const stalePending =
    row.status === "pending" &&
    Date.now() - new Date(row.created_at).getTime() > 120_000;
  return {
    id: row.id,
    conversationId: row.conversation_id,
    role: row.role,
    content: row.content,
    status: stalePending ? "interrupted" : row.status,
    providerId: row.provider_id,
    modelId: row.model_id,
    providerMetadata: row.provider_metadata,
    usage: row.usage,
    errorMessage: row.error_message,
    attachments: row.attachments ?? null,
    createdAt: row.created_at,
  };
}

export async function listConversations(
  limit = 25,
  offset = 0,
): Promise<Conversation[]> {
  const client = requireSupabase();
  const { data, error } = await client
    .from("conversations")
    .select("id,title,provider_id,model_id,created_at,updated_at")
    .order("updated_at", { ascending: false })
    .range(offset, offset + limit - 1);
  if (error) throw dbError("Could not load conversations.", error);
  return ((data ?? []) as ConversationRow[]).map(mapConversation);
}

export async function searchConversations(
  query: string,
  limit = 25,
  offset = 0,
): Promise<SearchConversationResult[]> {
  const client = requireSupabase();
  const { data, error } = await client.rpc("search_conversations", {
    p_query: query,
    p_limit: limit,
    p_offset: offset,
  });
  if (error) throw dbError("Could not search conversations.", error);
  return (
    (data ?? []) as Array<
      ConversationRow & { snippet: string | null; rank: number }
    >
  ).map((row) => ({
    ...mapConversation(row),
    snippet: row.snippet,
    rank: row.rank,
  }));
}

export async function createConversation(input: {
  providerId: string | null;
  modelId: string | null;
  title?: string;
}): Promise<Conversation> {
  const client = requireSupabase();
  const {
    data: { user },
  } = await client.auth.getUser();
  if (!user) {
    throw new ApiClientError("Your session has expired. Sign in again.", {
      code: "unauthenticated",
      status: 401,
    });
  }
  const { data, error } = await client
    .from("conversations")
    .insert({
      user_id: user.id,
      title: input.title ?? "New conversation",
      provider_id: input.providerId,
      model_id: input.modelId,
    })
    .select("id,title,provider_id,model_id,created_at,updated_at")
    .single();
  if (error || !data) throw dbError("Could not create a conversation.", error);
  return mapConversation(data as ConversationRow);
}

export async function renameConversation(id: string, title: string): Promise<void> {
  const client = requireSupabase();
  const trimmed = title.trim();
  if (!trimmed) throw new ApiClientError("A conversation title is required.");
  const { error } = await client
    .from("conversations")
    .update({ title: trimmed.slice(0, 200) })
    .eq("id", id);
  if (error) throw dbError("Could not rename the conversation.", error);
}

export async function deleteConversation(id: string): Promise<void> {
  const client = requireSupabase();
  const { error } = await client.from("conversations").delete().eq("id", id);
  if (error) throw dbError("Could not delete the conversation.", error);
}

export async function updateConversationSelection(
  id: string,
  providerId: string,
  modelId: string,
): Promise<void> {
  const client = requireSupabase();
  const { error } = await client
    .from("conversations")
    .update({ provider_id: providerId, model_id: modelId })
    .eq("id", id);
  if (error) throw dbError("Could not save the conversation model.", error);
}

export async function getConversation(id: string): Promise<Conversation | null> {
  const client = requireSupabase();
  const { data, error } = await client
    .from("conversations")
    .select("id,title,provider_id,model_id,created_at,updated_at")
    .eq("id", id)
    .maybeSingle();
  if (error) throw dbError("Could not load the conversation.", error);
  return data ? mapConversation(data as ConversationRow) : null;
}

export async function loadMessages(
  conversationId: string,
  options: { before?: string; limit?: number } = {},
): Promise<Message[]> {
  const client = requireSupabase();
  const limit = options.limit ?? 80;
  let query = client
    .from("messages")
    .select(
      "id,conversation_id,role,content,status,provider_id,model_id,provider_metadata,usage,error_message,attachments,created_at",
    )
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (options.before) query = query.lt("created_at", options.before);
  const { data, error } = await query;
  if (error) throw dbError("Could not load messages.", error);
  return ((data ?? []) as MessageRow[]).map(mapMessageRow).reverse();
}

export async function getPreferences(): Promise<UserPreferences> {
  const client = requireSupabase();
  const {
    data: { user },
  } = await client.auth.getUser();
  if (!user) {
    throw new ApiClientError("Your session has expired. Sign in again.", {
      code: "unauthenticated",
      status: 401,
    });
  }

  const { data: profile, error: profileError } = await client
    .from("profiles")
    .select("display_name")
    .eq("user_id", user.id)
    .maybeSingle();
  if (profileError) throw dbError("Could not load your profile.", profileError);

  // The appearance columns arrive with the 20261024000000 migration and the
  // budget columns with 20261027000000. Each fallback keeps the app usable on
  // an older database instead of failing to boot.
  const baseColumns =
    "default_provider_id,default_model_id,reasoning_preset,theme,background_style,background_path,background_updated_at";
  let preferencesResult = await client
    .from("user_preferences")
    .select(`${baseColumns},daily_token_budget,monthly_token_budget`)
    .eq("user_id", user.id)
    .maybeSingle();

  if (preferencesResult.error?.code === "42703") {
    preferencesResult = await client
      .from("user_preferences")
      .select(baseColumns)
      .eq("user_id", user.id)
      .maybeSingle();
  }

  if (preferencesResult.error?.code === "42703") {
    // Token migration applied but appearance migration still missing.
    preferencesResult = await client
      .from("user_preferences")
      .select(
        "default_provider_id,default_model_id,reasoning_preset,theme,daily_token_budget,monthly_token_budget",
      )
      .eq("user_id", user.id)
      .maybeSingle();
  }

  if (preferencesResult.error?.code === "42703") {
    preferencesResult = await client
      .from("user_preferences")
      .select("default_provider_id,default_model_id,reasoning_preset,theme")
      .eq("user_id", user.id)
      .maybeSingle();
  }

  if (preferencesResult.error) {
    throw dbError("Could not load your preferences.", preferencesResult.error);
  }
  const preferences = preferencesResult.data;

  const fallbackName =
    (user.user_metadata?.display_name as string | undefined) || "Owner";

  const pref = preferences as PreferenceRow | null;
  return {
    displayName: profile?.display_name || fallbackName,
    defaultProviderId: pref?.default_provider_id ?? null,
    defaultModelId: pref?.default_model_id ?? null,
    reasoningPreset: pref?.reasoning_preset ?? "high",
    theme: pref?.theme ?? "dark",
    backgroundStyle: pref?.background_style ?? "graphite",
    backgroundVersion: pref?.background_updated_at ?? null,
    dailyTokenBudget: clampBudget(
      Number(pref?.daily_token_budget ?? DEFAULT_TOKEN_BUDGET.daily),
      "daily",
      DEFAULT_TOKEN_BUDGET.daily,
    ),
    monthlyTokenBudget: clampBudget(
      Number(pref?.monthly_token_budget ?? DEFAULT_TOKEN_BUDGET.monthly),
      "monthly",
      DEFAULT_TOKEN_BUDGET.monthly,
    ),
  };
}

export async function savePreferences(
  input: Partial<UserPreferences>,
): Promise<void> {
  const client = requireSupabase();
  const {
    data: { user },
  } = await client.auth.getUser();
  if (!user) {
    throw new ApiClientError("Your session has expired. Sign in again.", {
      code: "unauthenticated",
      status: 401,
    });
  }

  if (input.displayName !== undefined) {
    const displayName = input.displayName.trim().slice(0, 80);
    if (!displayName) {
      throw new ApiClientError("Display name cannot be empty.");
    }
    const { error } = await client
      .from("profiles")
      .upsert(
        { user_id: user.id, display_name: displayName },
        { onConflict: "user_id" },
      );
    if (error) throw dbError("Could not save your display name.", error);
  }

  const updates: Record<string, unknown> = {};
  if (input.defaultProviderId !== undefined) {
    updates.default_provider_id = input.defaultProviderId;
  }
  if (input.defaultModelId !== undefined) {
    updates.default_model_id = input.defaultModelId;
  }
  if (input.reasoningPreset !== undefined) {
    updates.reasoning_preset = input.reasoningPreset;
  }
  if (input.theme !== undefined) updates.theme = input.theme;
  if (input.backgroundStyle !== undefined) {
    updates.background_style = input.backgroundStyle;
  }

  const dailyBudget =
    input.dailyTokenBudget !== undefined
      ? clampBudget(
          Number(input.dailyTokenBudget),
          "daily",
          DEFAULT_TOKEN_BUDGET.daily,
        )
      : undefined;
  const monthlyBudget =
    input.monthlyTokenBudget !== undefined
      ? clampBudget(
          Number(input.monthlyTokenBudget),
          "monthly",
          DEFAULT_TOKEN_BUDGET.monthly,
        )
      : undefined;

  if (
    dailyBudget !== undefined &&
    monthlyBudget !== undefined &&
    dailyBudget > monthlyBudget
  ) {
    throw new ApiClientError(
      "Budget harian tidak boleh lebih besar daripada budget bulanan.",
    );
  }

  if (dailyBudget !== undefined) updates.daily_token_budget = dailyBudget;
  if (monthlyBudget !== undefined) updates.monthly_token_budget = monthlyBudget;

  if (Object.keys(updates).length > 0) {
    let { error } = await client
      .from("user_preferences")
      .upsert({ user_id: user.id, ...updates }, { onConflict: "user_id" });

    // Migration not applied yet: drop the appearance-only field and retry so
    // the rest of the preferences still save.
    if (error?.code === "42703" && "background_style" in updates) {
      const { background_style: _ignored, ...rest } = updates;
      void _ignored;
      if (Object.keys(rest).length > 0) {
        ({ error } = await client
          .from("user_preferences")
          .upsert({ user_id: user.id, ...rest }, { onConflict: "user_id" }));
      } else {
        error = null;
      }
    }

    if (
      error?.code === "42703" &&
      ("daily_token_budget" in updates || "monthly_token_budget" in updates)
    ) {
      throw new ApiClientError(
        "Budget token belum bisa disimpan. Jalankan migration 20261027000000_token_budgets.sql di Supabase, lalu coba lagi.",
        { code: "token_budget_migration_required", status: 409 },
      );
    }

    if (error) throw dbError("Could not save your preferences.", error);
  }
}
