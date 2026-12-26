import type {
  ProviderModel,
  ProviderType,
} from "../../shared/types.js";
import { ProviderRequestError } from "../errors.js";
import {
  assertOkResponse,
  parseJsonResponse,
  providerErrorMessage,
  providerFetch,
  readTextLimited,
} from "./http.js";
import { heuristicCapabilities } from "./reasoning.js";
import type { ProviderRecord } from "./types.js";
import { endpoint, normalizeBaseUrl } from "./url.js";

const CATALOG_TIMEOUT_MS = 30_000;

interface OpenRouterModel {
  id: string;
  name?: string;
  description?: string;
  context_length?: number;
  architecture?: {
    input_modalities?: string[];
    output_modalities?: string[];
  };
  pricing?: { prompt?: string; completion?: string };
  supported_parameters?: string[];
  top_provider?: { context_length?: number; max_completion_tokens?: number };
  reasoning?: {
    supported_efforts?: string[] | null;
    default_effort?: string;
    mandatory?: boolean;
  } | null;
}

interface AnthropicModel {
  id: string;
  display_name?: string;
  created_at?: string;
  type?: string;
}

interface GoogleModel {
  name: string;
  displayName?: string;
  description?: string;
  inputTokenLimit?: number;
  outputTokenLimit?: number;
  supportedGenerationMethods?: string[];
  thinking?: boolean;
}

function toPerMillion(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const number = Number(value);
  if (!Number.isFinite(number)) return value;
  if (number === 0) return "0";
  return (number * 1_000_000).toFixed(6).replace(/0+$/, "").replace(/\.$/, "");
}

function openRouterHeaders(apiKey: string, appOrigin?: string): Record<string, string> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${apiKey}`,
    "Content-Type": "application/json",
    "X-OpenRouter-Title": "AKTO AI",
    "User-Agent": "AKTO-AI/1.0",
  };
  if (appOrigin) {
    try {
      const origin = new URL(appOrigin).origin;
      headers["HTTP-Referer"] = origin;
    } catch {
      // Ignore malformed optional attribution origin.
    }
  }
  return headers;
}

export function mapOpenRouterModel(
  model: OpenRouterModel,
  provider: ProviderRecord,
): ProviderModel {
  const reasoningEnabled =
    Boolean(model.reasoning) ||
    Boolean(model.supported_parameters?.includes("reasoning")) ||
    Boolean(model.supported_parameters?.includes("include_reasoning")) ||
    Boolean(provider.supports_reasoning);
  const inputs = model.architecture?.input_modalities ?? [];
  const efforts = Array.isArray(model.reasoning?.supported_efforts)
    ? model.reasoning.supported_efforts
    : undefined;

  return {
    id: model.id,
    name: model.name || model.id,
    description: model.description?.slice(0, 420),
    providerId: provider.id,
    providerName: provider.name,
    providerType: provider.type,
    contextLength:
      model.top_provider?.context_length ?? model.context_length ?? undefined,
    maxOutputTokens: model.top_provider?.max_completion_tokens ?? undefined,
    inputModalities: inputs.length ? inputs : undefined,
    supportedParameters: model.supported_parameters,
    supportedReasoningEfforts: efforts,
    pricing: {
      prompt: toPerMillion(model.pricing?.prompt),
      completion: toPerMillion(model.pricing?.completion),
      unit: "per-million-tokens",
    },
    capabilities: {
      reasoning: reasoningEnabled,
      reasoningMode: reasoningEnabled ? "openrouter-effort" : "none",
      reasoningNote: reasoningEnabled
        ? model.reasoning
          ? "Reasoning effort is exposed by the OpenRouter model catalog."
          : "Reasoning is accepted by this model, but effort-level metadata was not supplied."
        : "This model does not advertise reasoning support.",
      vision: inputs.includes("image"),
      tools: Boolean(model.supported_parameters?.includes("tools")),
      streaming: true,
    },
    source: "remote",
  };
}

export function mapOpenAIModel(
  raw: { id: string; created?: number; owned_by?: string },
  provider: ProviderRecord,
): ProviderModel {
  const capabilities = heuristicCapabilities(provider.type, raw.id, {
    supportsReasoning: provider.supports_reasoning ?? false,
  });
  return {
    id: raw.id,
    name: raw.id,
    providerId: provider.id,
    providerName: provider.name,
    providerType: provider.type,
    capabilities,
    source: "remote",
  };
}

export function mapAnthropicModel(
  raw: AnthropicModel,
  provider: ProviderRecord,
): ProviderModel {
  const capabilities = heuristicCapabilities("anthropic", raw.id, {
    supportsReasoning: provider.supports_reasoning ?? false,
  });
  return {
    id: raw.id,
    name: raw.display_name || raw.id,
    providerId: provider.id,
    providerName: provider.name,
    providerType: provider.type,
    capabilities,
    source: "remote",
  };
}

export function mapGoogleModel(
  raw: GoogleModel,
  provider: ProviderRecord,
): ProviderModel {
  const id = raw.name.replace(/^models\//, "");
  const capabilities = heuristicCapabilities("google", id, {
    supportsReasoning: raw.thinking || provider.supports_reasoning === true,
  });
  return {
    id,
    name: raw.displayName || id,
    description: raw.description?.slice(0, 420),
    providerId: provider.id,
    providerName: provider.name,
    providerType: provider.type,
    contextLength: raw.inputTokenLimit,
    maxOutputTokens: raw.outputTokenLimit,
    inputModalities: /gemini/i.test(id) ? ["text", "image"] : ["text"],
    capabilities,
    source: "remote",
  };
}

async function fetchOpenRouterModels(
  provider: ProviderRecord,
  apiKey: string,
  appOrigin: string | undefined,
  signal?: AbortSignal,
): Promise<ProviderModel[]> {
  const base = normalizeBaseUrl(provider.type, provider.base_url);
  const response = await providerFetch(
    endpoint(base, "models"),
    { headers: openRouterHeaders(apiKey, appOrigin) },
    CATALOG_TIMEOUT_MS,
    signal,
  );
  await assertOkResponse(response);
  const data = await parseJsonResponse<{ data?: OpenRouterModel[] }>(response);
  if (!Array.isArray(data.data)) {
    throw new ProviderRequestError(
      "OpenRouter returned an unexpected model catalog response.",
      { code: "invalid_catalog", status: 502 },
    );
  }
  return data.data
    .filter((model) => typeof model.id === "string")
    .map((model) => mapOpenRouterModel(model, provider));
}

async function fetchOpenAICompatibleModels(
  provider: ProviderRecord,
  apiKey: string,
  signal?: AbortSignal,
): Promise<ProviderModel[]> {
  const base = normalizeBaseUrl(provider.type, provider.base_url);
  const response = await providerFetch(
    endpoint(base, "models"),
    {
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: "application/json",
        "User-Agent": "AKTO-AI/1.0",
      },
    },
    CATALOG_TIMEOUT_MS,
    signal,
  );

  if (!response.ok) {
    const raw = await readTextLimited(response).catch(() => "");
    const message = providerErrorMessage(raw, response.status);
    if (response.status === 404 || response.status === 405) {
      throw new ProviderRequestError(
        "This endpoint does not expose a compatible model-list API. Add model IDs manually instead.",
        {
          code: "model_discovery_unsupported",
          providerStatus: response.status,
          status: 422,
        },
      );
    }
    throw new ProviderRequestError(message, {
      code:
        response.status === 401 || response.status === 403
          ? "invalid_credentials"
          : "provider_error",
      providerStatus: response.status,
      status: response.status === 401 ? 401 : 502,
    });
  }

  const data = await parseJsonResponse<{
    data?: Array<{ id?: string; created?: number; owned_by?: string }>;
  }>(response);

  if (!Array.isArray(data.data)) {
    throw new ProviderRequestError(
      "The provider returned an unexpected model-list response. Add model IDs manually if needed.",
      { code: "invalid_catalog", status: 422 },
    );
  }

  const excluded =
    /(embedding|embed-|whisper|tts-|dall-e|moderation|audio|image-|realtime|transcribe)/i;

  return data.data
    .filter(
      (model): model is { id: string; created?: number; owned_by?: string } =>
        typeof model.id === "string" &&
        model.id.length > 0 &&
        !excluded.test(model.id) &&
        (provider.type === "openai-compatible" || /^(gpt|o[134]|chatgpt)/i.test(model.id)),
    )
    .map((model) => mapOpenAIModel(model, provider))
    .sort((a, b) => a.id.localeCompare(b.id));
}

async function fetchAnthropicModels(
  provider: ProviderRecord,
  apiKey: string,
  signal?: AbortSignal,
): Promise<ProviderModel[]> {
  const base = normalizeBaseUrl(provider.type, provider.base_url);
  const response = await providerFetch(
    endpoint(base, "v1/models?limit=1000"),
    {
      headers: {
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
        Accept: "application/json",
        "User-Agent": "AKTO-AI/1.0",
      },
    },
    CATALOG_TIMEOUT_MS,
    signal,
  );
  await assertOkResponse(response);
  const data = await parseJsonResponse<{ data?: AnthropicModel[] }>(response);
  if (!Array.isArray(data.data)) {
    throw new ProviderRequestError(
      "Anthropic returned an unexpected model-list response.",
      { code: "invalid_catalog", status: 502 },
    );
  }
  return data.data
    .filter((model) => typeof model.id === "string")
    .map((model) => mapAnthropicModel(model, provider));
}

async function fetchGoogleModels(
  provider: ProviderRecord,
  apiKey: string,
  signal?: AbortSignal,
): Promise<ProviderModel[]> {
  const base = normalizeBaseUrl(provider.type, provider.base_url);
  const url = new URL(endpoint(base, "models"));
  url.searchParams.set("pageSize", "1000");

  const response = await providerFetch(
    url.toString(),
    {
      headers: {
        "x-goog-api-key": apiKey,
        Accept: "application/json",
        "User-Agent": "AKTO-AI/1.0",
      },
    },
    CATALOG_TIMEOUT_MS,
    signal,
  );
  await assertOkResponse(response);
  const data = await parseJsonResponse<{ models?: GoogleModel[] }>(response);
  if (!Array.isArray(data.models)) {
    throw new ProviderRequestError(
      "Google returned an unexpected model-list response.",
      { code: "invalid_catalog", status: 502 },
    );
  }
  return data.models
    .filter(
      (model) =>
        typeof model.name === "string" &&
        model.supportedGenerationMethods?.includes("generateContent") !== false,
    )
    .map((model) => mapGoogleModel(model, provider));
}

export async function fetchProviderCatalog(
  provider: ProviderRecord,
  apiKey: string,
  appOrigin?: string,
  signal?: AbortSignal,
): Promise<ProviderModel[]> {
  switch (provider.type) {
    case "openrouter":
      return fetchOpenRouterModels(provider, apiKey, appOrigin, signal);
    case "openai":
    case "openai-compatible":
      return fetchOpenAICompatibleModels(provider, apiKey, signal);
    case "anthropic":
      return fetchAnthropicModels(provider, apiKey, signal);
    case "google":
      return fetchGoogleModels(provider, apiKey, signal);
    default:
      throw new ProviderRequestError("Unsupported provider type.", {
        code: "unsupported_provider",
        status: 400,
      });
  }
}

export const PROVIDER_TYPES_SUPPORTED: ProviderType[] = [
  "openrouter",
  "openai",
  "openai-compatible",
  "anthropic",
  "google",
];
