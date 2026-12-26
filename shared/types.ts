export const PROVIDER_TYPES = [
  "openrouter",
  "openai",
  "openai-compatible",
  "anthropic",
  "google",
] as const;

export type ProviderType = (typeof PROVIDER_TYPES)[number];

export const REASONING_PRESETS = ["low", "high", "max"] as const;
export type ReasoningPreset = (typeof REASONING_PRESETS)[number];

/**
 * Categories used to keep token spend predictable. "auto" is a request-only
 * choice; the server resolves it to one concrete category before calling a
 * provider and records that category with the response.
 */
export const TOKEN_CATEGORIES = [
  "chat",
  "code",
  "analysis",
  "document",
  "image",
] as const;
export type TokenCategory = (typeof TOKEN_CATEGORIES)[number];
export type TokenCategoryChoice = TokenCategory | "auto";

export type ReasoningMode =
  | "openrouter-effort"
  | "openai-effort"
  | "anthropic-budget"
  | "google-budget"
  | "none";

export interface ModelCapabilities {
  reasoning: boolean;
  reasoningMode: ReasoningMode;
  reasoningNote?: string;
  vision: boolean;
  tools: boolean;
  streaming: boolean;
}

export interface ModelPricing {
  prompt?: string;
  completion?: string;
  unit?: "per-token" | "per-million-tokens";
}

export interface ProviderModel {
  id: string;
  name: string;
  providerId: string;
  providerName: string;
  providerType: ProviderType;
  contextLength?: number;
  maxOutputTokens?: number;
  inputModalities?: string[];
  pricing?: ModelPricing;
  supportedParameters?: string[];
  supportedReasoningEfforts?: string[];
  capabilities: ModelCapabilities;
  source: "remote" | "manual";
  description?: string;
}

export type ProviderTestStatus =
  | "connected"
  | "invalid_credentials"
  | "invalid_endpoint"
  | "provider_unavailable"
  | "model_unavailable"
  | "rate_limited"
  | "configuration_incomplete"
  | "inconclusive";

export interface ProviderTestResult {
  status: ProviderTestStatus;
  ok: boolean;
  kind: "connection" | "model";
  message: string;
  modelCount?: number;
  testedModel?: string;
  httpStatus?: number;
  testedAt: string;
}

export interface ProviderSummary {
  id: string;
  name: string;
  type: ProviderType;
  baseUrl: string | null;
  enabled: boolean;
  hasKey: boolean;
  keyHint: string | null;
  defaultModel: string | null;
  manualModels: string[];
  supportsReasoning: boolean;
  modelCount: number | null;
  modelsCachedAt: string | null;
  lastTestStatus: ProviderTestStatus | null;
  lastTestedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Conversation {
  id: string;
  title: string;
  providerId: string | null;
  modelId: string | null;
  createdAt: string;
  updatedAt: string;
}

export type MessageRole = "user" | "assistant" | "system";

export type MessageStatus = "pending" | "complete" | "failed" | "interrupted";

export interface MessageUsage {
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
}

export interface MessageAttachment {
  id: string;
  kind: "image" | "file";
  name: string;
  mimeType: string;
  size: number;
  /**
   * Base64 data URL. Only stored for images, and only for the message that
   * introduced them; older turns are not re-sent to the provider.
   */
  dataUrl?: string;
  /** Extracted text for small text-based files. Capped server-side. */
  text?: string;
}

export interface Message {
  id: string;
  conversationId: string;
  role: MessageRole;
  content: string;
  status: MessageStatus;
  providerId: string | null;
  modelId: string | null;
  providerMetadata: Record<string, unknown> | null;
  usage: MessageUsage | null;
  errorMessage: string | null;
  attachments: MessageAttachment[] | null;
  createdAt: string;
}

export type BackgroundStyle =
  | "graphite"
  | "oled"
  | "aurora"
  | "nebula"
  | "custom";

export interface UserPreferences {
  displayName: string;
  defaultProviderId: string | null;
  defaultModelId: string | null;
  reasoningPreset: ReasoningPreset;
  theme: "dark" | "oled";
  backgroundStyle: BackgroundStyle;
  backgroundVersion: string | null;
  /** Server-enforced spend guard. Defaults to a deliberately small budget. */
  dailyTokenBudget: number;
  monthlyTokenBudget: number;
}

export interface TokenBudgetMeta {
  category: TokenCategory;
  historyTokens: number;
  estimatedInputTokens: number;
  maxOutputTokens: number;
  dailyRemaining: number;
  monthlyRemaining: number;
}

export interface TokenUsageBucket {
  key: string;
  tokens: number;
  requests: number;
}

export interface TokenUsageDay {
  date: string;
  tokens: number;
  requests: number;
}

export interface TokenCategoryCap {
  category: TokenCategory;
  historyTokens: number;
  maxOutputTokens: number;
}

export interface TokenUsageSummary {
  todayTokens: number;
  monthTokens: number;
  todayRequests: number;
  monthRequests: number;
  dailyBudget: number;
  monthlyBudget: number;
  /** False until the token-budget migration is applied. Defaults still apply. */
  budgetEditable: boolean;
  categories: TokenUsageBucket[];
  models: TokenUsageBucket[];
  daily: TokenUsageDay[];
  categoryCaps: TokenCategoryCap[];
  resetAt: { daily: string; monthly: string };
  generatedAt: string;
}

/**
 * Guests cannot upload images, so the image category is intentionally absent
 * from guest-link choices. The server pins guest reasoning to the cheap "low"
 * preset and uses these category caps for history/output.
 */
export const GUEST_TOKEN_CATEGORIES = [
  "chat",
  "code",
  "analysis",
  "document",
] as const;
export type GuestTokenCategory = (typeof GUEST_TOKEN_CATEGORIES)[number];

export type GuestLinkStatus = "active" | "expired" | "revoked";

export interface GuestQuota {
  totalMessages: number;
  todayMessages: number;
  maxTotalMessages: number;
  maxDailyMessages: number;
  remainingTotal: number;
  remainingDaily: number;
}

/** Public link metadata safe to show inside the password-gated guest page. */
export interface GuestLinkPublic {
  id: string;
  name: string;
  modelId: string;
  modelName: string | null;
  tokenCategory: GuestTokenCategory;
  expiresAt: string;
  createdAt: string;
  quota: GuestQuota;
}

/** Owner-facing link row. Never contains a password or raw token. */
export interface GuestLinkSummary {
  id: string;
  name: string;
  providerId: string;
  providerName: string | null;
  modelId: string;
  tokenCategory: GuestTokenCategory;
  maxTotalMessages: number;
  maxDailyMessages: number;
  expiresAt: string;
  revokedAt: string | null;
  lastUsedAt: string | null;
  createdAt: string;
  totalMessages: number;
  todayMessages: number;
  remainingTotal: number;
  remainingDaily: number;
  status: GuestLinkStatus;
  linkAvailable: boolean;
}

export interface GuestSessionResponse {
  link: GuestLinkPublic;
  conversationId: string;
  messages: Message[];
  serverTime: string;
}

export interface ChatStreamMeta {
  type: "meta";
  conversationId: string;
  userMessage?: Message;
  assistantMessageId: string;
  providerName: string;
  providerId: string;
  modelId: string;
  modelName?: string;
  /** Concrete category chosen for this request (auto is resolved server-side). */
  category?: TokenCategory;
  tokenBudget?: TokenBudgetMeta;
  /** Present only on limited guest-link chats. */
  guest?: GuestQuota;
  reasoning: {
    requested: ReasoningPreset;
    applied: boolean;
    note?: string;
    mode: ReasoningMode;
  };
}

export type ChatStreamEvent =
  | ChatStreamMeta
  | { type: "delta"; text: string }
  | { type: "usage"; usage: MessageUsage }
  | { type: "done"; message: Message }
  | {
      type: "error";
      code: string;
      message: string;
      retryable: boolean;
      status?: number;
      assistantMessageId?: string;
    };

export interface OwnerIdentity {
  id: string;
  displayName: string;
  createdAt: string | null;
  /** Whether a birth-date verifier is configured for password changes. */
  verificationConfigured?: boolean;
}

export interface AuthSessionPayload {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  user: OwnerIdentity;
}

export interface MeResponse {
  authenticated: true;
  isOwner: boolean;
  userId: string;
}

export interface SearchConversationResult extends Conversation {
  snippet: string | null;
  rank: number;
}
