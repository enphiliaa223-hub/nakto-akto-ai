import type {
  ProviderModel,
  ProviderTestStatus,
  ProviderType,
  ReasoningPreset,
} from "../../shared/types.js";

export interface ProviderRecord {
  id: string;
  user_id: string;
  name: string;
  type: ProviderType;
  base_url: string | null;
  encrypted_api_key: string;
  api_key_hint: string | null;
  encryption_key_fingerprint: string | null;
  default_model: string | null;
  manual_models: string[] | null;
  supports_reasoning: boolean | null;
  models_cache: ProviderModel[] | null;
  models_cached_at: string | null;
  enabled: boolean;
  last_test_status: ProviderTestStatus | null;
  last_tested_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ChatImage {
  mimeType: string;
  /** Base64 payload without the `data:` prefix. */
  data: string;
}

export interface ChatTurn {
  role: "user" | "assistant" | "system";
  content: string;
  images?: ChatImage[];
}

export interface ProviderChatParams {
  model: string;
  messages: ChatTurn[];
  reasoningPreset: ReasoningPreset;
  maxOutputTokens: number;
  signal: AbortSignal;
  appOrigin?: string;
}

export interface StreamDelta {
  text?: string;
  usage?: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
  };
}

export interface ReasoningResult {
  params: Record<string, unknown>;
  applied: boolean;
  note?: string;
  mode:
    | "openrouter-effort"
    | "openai-effort"
    | "anthropic-budget"
    | "google-budget"
    | "none";
  maxTokens?: number;
}

export interface ModelListResult {
  models: ProviderModel[];
  fetchedAt: string;
}

export interface ChatAdapter {
  listModels(
    provider: ProviderRecord,
    apiKey: string,
    signal?: AbortSignal,
  ): Promise<ProviderModel[]>;
  streamChat(
    provider: ProviderRecord,
    apiKey: string,
    params: ProviderChatParams,
  ): AsyncGenerator<StreamDelta, void, void>;
  testModel?(
    provider: ProviderRecord,
    apiKey: string,
    model: string,
    signal?: AbortSignal,
  ): Promise<void>;
}
