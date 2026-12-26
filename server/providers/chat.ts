import { ProviderRequestError } from "../errors.js";
import { redactSecrets } from "../redact.js";
import {
  assertOkResponse,
  iterateSse,
  parseJsonResponse,
  parseUsage,
  providerErrorMessage,
  providerFetch,
} from "./http.js";
import { resolveReasoning } from "./reasoning.js";
import type {
  ChatAdapter,
  ChatTurn,
  ProviderChatParams,
  ProviderRecord,
  StreamDelta,
} from "./types.js";
import { endpoint, normalizeBaseUrl } from "./url.js";

const CHAT_TIMEOUT_MS = 120_000;

/**
 * OpenAI-compatible message shape. Images become `image_url` parts with the
 * base64 data URL, which every vision-capable OpenAI-compatible provider
 * accepts (OpenAI, OpenRouter, Groq, Mistral, xAI, local gateways, …).
 */
function openAIMessage(turn: ChatTurn): Record<string, unknown> {
  if (!turn.images?.length) {
    return { role: turn.role, content: turn.content };
  }
  const parts: Array<Record<string, unknown>> = [];
  if (turn.content.trim()) {
    parts.push({ type: "text", text: turn.content });
  }
  for (const image of turn.images) {
    parts.push({
      type: "image_url",
      image_url: { url: `data:${image.mimeType};base64,${image.data}` },
    });
  }
  return { role: turn.role, content: parts };
}

function extractOpenAIText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === "string") return part;
        if (
          part &&
          typeof part === "object" &&
          "text" in part &&
          typeof (part as { text?: unknown }).text === "string"
        ) {
          return (part as { text: string }).text;
        }
        return "";
      })
      .join("");
  }
  return "";
}

function ensureHttpsBase(baseUrl: string | null): string {
  if (!baseUrl) {
    throw new ProviderRequestError("The provider base URL is missing.", {
      code: "configuration_incomplete",
      status: 400,
    });
  }
  return baseUrl;
}

export const openAIChatAdapter: ChatAdapter = {
  async listModels() {
    throw new ProviderRequestError("Use the catalog service for model discovery.", {
      code: "not_implemented",
      status: 500,
    });
  },

  async *streamChat(provider, apiKey, params: ProviderChatParams) {
    const base = ensureHttpsBase(normalizeBaseUrl(provider.type, provider.base_url));
    const reasoning = resolveReasoning(provider, params.model, params.reasoningPreset);

    const headers: Record<string, string> = {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      Accept: "text/event-stream",
      "User-Agent": "AKTO-AI/1.0",
    };
    if (provider.type === "openrouter") {
      headers["X-OpenRouter-Title"] = "AKTO AI";
      if (params.appOrigin) {
        try {
          headers["HTTP-Referer"] = new URL(params.appOrigin).origin;
        } catch {
          // Optional attribution header only.
        }
      }
    }

    const body: Record<string, unknown> = {
      model: params.model,
      messages: params.messages.map(openAIMessage),
      stream: true,
      ...reasoning.params,
    };
    if (provider.type === "openai") {
      body.stream_options = { include_usage: true };
      body.max_completion_tokens = params.maxOutputTokens;
    } else {
      body.max_tokens = params.maxOutputTokens;
    }
    if (reasoning.maxTokens) body.max_tokens = reasoning.maxTokens;

    const response = await providerFetch(
      endpoint(base, "chat/completions"),
      {
        method: "POST",
        headers,
        body: JSON.stringify(body),
      },
      CHAT_TIMEOUT_MS,
      params.signal,
    );

    await assertOkResponse(response, params.model);

    const contentType = response.headers.get("content-type") ?? "";
    if (contentType.includes("application/json")) {
      const data = await parseJsonResponse<{
        choices?: Array<{
          message?: { content?: unknown };
          text?: string;
          error?: { message?: string };
        }>;
        usage?: unknown;
        error?: { message?: string };
      }>(response);
      if (data.error?.message) {
        throw new ProviderRequestError(redactSecrets(data.error.message, 320), {
          code: "provider_error",
          status: 502,
        });
      }
      const choice = data.choices?.[0];
      if (choice?.error?.message) {
        throw new ProviderRequestError(redactSecrets(choice.error.message, 320), {
          code: "provider_error",
          status: 502,
        });
      }
      const text =
        extractOpenAIText(choice?.message?.content) || choice?.text || "";
      if (text) yield { text };
      const usage = parseUsage(data.usage);
      if (usage) yield { usage };
      return;
    }

    for await (const message of iterateSse(response, params.signal)) {
      if (message.data === "[DONE]") break;
      let payload: {
        choices?: Array<{
          delta?: { content?: unknown };
          text?: string;
          error?: { message?: string };
        }>;
        usage?: unknown;
        error?: { message?: string };
      };
      try {
        payload = JSON.parse(message.data) as typeof payload;
      } catch {
        continue;
      }
      if (payload.error?.message) {
        throw new ProviderRequestError(redactSecrets(payload.error.message, 320), {
          code: "provider_error",
          status: 502,
        });
      }
      const choice = payload.choices?.[0];
      if (choice?.error?.message) {
        throw new ProviderRequestError(redactSecrets(choice.error.message, 320), {
          code: "provider_error",
          status: 502,
        });
      }
      const text =
        extractOpenAIText(choice?.delta?.content) || choice?.text || "";
      if (text) yield { text };
      const usage = parseUsage(payload.usage);
      if (usage) yield { usage };
    }
  },

  async testModel(provider, apiKey, model, signal) {
    const base = ensureHttpsBase(normalizeBaseUrl(provider.type, provider.base_url));
    const headers: Record<string, string> = {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "User-Agent": "AKTO-AI/1.0",
    };
    if (provider.type === "openrouter") {
      headers["X-OpenRouter-Title"] = "AKTO AI";
    }
    const body: Record<string, unknown> = {
      model,
      messages: [{ role: "user", content: "Reply with the single word: OK" }],
      stream: false,
    };
    if (provider.type === "openai") body.max_completion_tokens = 32;
    else body.max_tokens = 32;

    const response = await providerFetch(
      endpoint(base, "chat/completions"),
      { method: "POST", headers, body: JSON.stringify(body) },
      45_000,
      signal,
    );
    await assertOkResponse(response, model);
    const data = await parseJsonResponse<{
      error?: { message?: string };
      choices?: unknown[];
    }>(response);
    if (data.error?.message) {
      throw new ProviderRequestError(redactSecrets(data.error.message, 320), {
        code: "provider_error",
        status: 502,
      });
    }
  },
};

interface AnthropicBlock {
  type?: string;
  text?: string;
}

function anthropicContent(
  turn: ChatTurn,
): string | Array<Record<string, unknown>> {
  if (!turn.images?.length) return turn.content;
  const parts: Array<Record<string, unknown>> = [];
  if (turn.content.trim()) {
    parts.push({ type: "text", text: turn.content });
  }
  for (const image of turn.images) {
    parts.push({
      type: "image",
      source: {
        type: "base64",
        media_type: image.mimeType,
        data: image.data,
      },
    });
  }
  return parts;
}

function mergeAnthropicContent(
  existing: string | Array<Record<string, unknown>>,
  turn: ChatTurn,
): Array<Record<string, unknown>> {
  const left = Array.isArray(existing)
    ? existing
    : [{ type: "text", text: existing }];
  const next = anthropicContent(turn);
  return [
    ...left,
    ...(Array.isArray(next) ? next : [{ type: "text", text: next }]),
  ];
}

interface AnthropicStreamPayload {
  type?: string;
  delta?: { type?: string; text?: string; stop_reason?: string };
  message?: { usage?: { input_tokens?: number; output_tokens?: number } };
  usage?: { input_tokens?: number; output_tokens?: number };
  content_block?: AnthropicBlock;
  error?: { type?: string; message?: string };
  index?: number;
}

export const anthropicChatAdapter: ChatAdapter = {
  async listModels() {
    throw new ProviderRequestError("Use the catalog service for model discovery.", {
      code: "not_implemented",
      status: 500,
    });
  },

  async *streamChat(provider, apiKey, params): AsyncGenerator<StreamDelta> {
    const base = ensureHttpsBase(normalizeBaseUrl(provider.type, provider.base_url));
    const reasoning = resolveReasoning(provider, params.model, params.reasoningPreset);

    const system = params.messages
      .filter((message) => message.role === "system")
      .map((message) => message.content)
      .join("\n\n");

    const conversation: Array<{
      role: "user" | "assistant";
      content: string | Array<Record<string, unknown>>;
    }> = [];
    for (const message of params.messages) {
      if (message.role === "system" || !message.content.trim()) continue;
      const role = message.role === "assistant" ? "assistant" : "user";
      const last = conversation[conversation.length - 1];
      if (last && last.role === role) {
        last.content = mergeAnthropicContent(last.content, message);
      } else {
        conversation.push({ role, content: anthropicContent(message) });
      }
    }

    if (conversation.length === 0) {
      throw new ProviderRequestError("There is no message content to send.", {
        code: "empty_conversation",
        status: 400,
      });
    }

    const thinkingBudget = reasoning.applied
      ? ((reasoning.params.thinking as { budget_tokens?: number })
          ?.budget_tokens ?? 1024)
      : 0;
    const maxTokens = Math.max(256, params.maxOutputTokens + thinkingBudget);
    const body: Record<string, unknown> = {
      model: params.model,
      max_tokens: maxTokens,
      messages: conversation,
      stream: true,
      ...reasoning.params,
    };
    if (system) body.system = system;
    if (reasoning.applied) {
      body.thinking = {
        type: "enabled",
        budget_tokens: thinkingBudget,
      };
    }

    const response = await providerFetch(
      endpoint(base, "v1/messages"),
      {
        method: "POST",
        headers: {
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
          "content-type": "application/json",
          accept: "text/event-stream",
          "User-Agent": "AKTO-AI/1.0",
        },
        body: JSON.stringify(body),
      },
      CHAT_TIMEOUT_MS,
      params.signal,
    );

    await assertOkResponse(response, params.model);

    let inputTokens = 0;
    let outputTokens = 0;

    for await (const message of iterateSse(response, params.signal)) {
      if (message.data === "[DONE]") break;
      let payload: AnthropicStreamPayload;
      try {
        payload = JSON.parse(message.data) as AnthropicStreamPayload;
      } catch {
        continue;
      }
      if (payload.type === "error") {
        throw new ProviderRequestError(
          redactSecrets(payload.error?.message || "Anthropic returned an error.", 320),
          { code: "provider_error", status: 502 },
        );
      }
      if (payload.type === "message_start") {
        inputTokens = payload.message?.usage?.input_tokens ?? 0;
      }
      if (payload.type === "content_block_delta" && payload.delta?.text) {
        yield { text: payload.delta.text };
      }
      if (payload.type === "message_delta") {
        outputTokens = payload.usage?.output_tokens ?? outputTokens;
      }
    }

    if (inputTokens || outputTokens) {
      yield {
        usage: {
          promptTokens: inputTokens || undefined,
          completionTokens: outputTokens || undefined,
          totalTokens: inputTokens + outputTokens || undefined,
        },
      };
    }
  },

  async testModel(provider, apiKey, model, signal) {
    const base = ensureHttpsBase(normalizeBaseUrl(provider.type, provider.base_url));
    const response = await providerFetch(
      endpoint(base, "v1/messages"),
      {
        method: "POST",
        headers: {
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          model,
          max_tokens: 16,
          messages: [{ role: "user", content: "Reply with OK." }],
        }),
      },
      45_000,
      signal,
    );
    await assertOkResponse(response, model);
  },
};

interface GooglePart {
  text?: string;
  thought?: boolean;
}

function googleParts(turn: ChatTurn): Array<Record<string, unknown>> {
  const parts: Array<Record<string, unknown>> = [];
  if (turn.content.trim()) parts.push({ text: turn.content });
  for (const image of turn.images ?? []) {
    parts.push({
      inlineData: { mimeType: image.mimeType, data: image.data },
    });
  }
  return parts.length > 0 ? parts : [{ text: " " }];
}

interface GoogleStreamPayload {
  candidates?: Array<{
    content?: { parts?: GooglePart[] };
    finishReason?: string;
  }>;
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    totalTokenCount?: number;
  };
  error?: { message?: string; status?: string };
}

export const googleChatAdapter: ChatAdapter = {
  async listModels() {
    throw new ProviderRequestError("Use the catalog service for model discovery.", {
      code: "not_implemented",
      status: 500,
    });
  },

  async *streamChat(provider, apiKey, params): AsyncGenerator<StreamDelta> {
    const base = ensureHttpsBase(normalizeBaseUrl(provider.type, provider.base_url));
    const reasoning = resolveReasoning(provider, params.model, params.reasoningPreset);
    const modelId = params.model.replace(/^models\//, "");

    const system = params.messages
      .filter((message) => message.role === "system")
      .map((message) => message.content)
      .join("\n\n");

    const contents: Array<{
      role: "user" | "model";
      parts: Array<Record<string, unknown>>;
    }> = [];
    for (const message of params.messages) {
      if (message.role === "system" || !message.content.trim()) continue;
      const role = message.role === "assistant" ? "model" : "user";
      const last = contents[contents.length - 1];
      if (last && last.role === role) {
        last.parts.push(...googleParts(message));
      } else {
        contents.push({ role, parts: googleParts(message) });
      }
    }

    if (!contents.length) {
      throw new ProviderRequestError("There is no message content to send.", {
        code: "empty_conversation",
        status: 400,
      });
    }

    const thinkingConfig = reasoning.applied
      ? (reasoning.params.thinkingConfig as Record<string, unknown>)
      : undefined;

    const thinkingBudget = Number(
      (thinkingConfig?.thinkingBudget as number | undefined) ?? 0,
    );

    const body: Record<string, unknown> = {
      contents,
      generationConfig: {
        maxOutputTokens: params.maxOutputTokens + thinkingBudget,
        temperature: 0.8,
        ...(thinkingConfig ? { thinkingConfig } : {}),
      },
    };
    if (system) body.systemInstruction = { parts: [{ text: system }] };

    const url = new URL(
      endpoint(base, `models/${encodeURIComponent(modelId)}:streamGenerateContent`),
    );
    url.searchParams.set("alt", "sse");

    const response = await providerFetch(
      url.toString(),
      {
        method: "POST",
        headers: {
          "x-goog-api-key": apiKey,
          "content-type": "application/json",
          accept: "text/event-stream",
          "User-Agent": "AKTO-AI/1.0",
        },
        body: JSON.stringify(body),
      },
      CHAT_TIMEOUT_MS,
      params.signal,
    );
    await assertOkResponse(response, params.model);

    const contentType = response.headers.get("content-type") ?? "";
    if (contentType.includes("application/json")) {
      const data = await parseJsonResponse<GoogleStreamPayload>(response);
      if (data.error?.message) {
        throw new ProviderRequestError(redactSecrets(data.error.message, 320), {
          code: "provider_error",
          status: 502,
        });
      }
      const text =
        data.candidates?.[0]?.content?.parts
          ?.filter((part) => !part.thought)
          .map((part) => part.text ?? "")
          .join("") ?? "";
      if (text) yield { text };
      yield usageFromGoogle(data.usageMetadata);
      return;
    }

    for await (const message of iterateSse(response, params.signal)) {
      let payload: GoogleStreamPayload;
      try {
        payload = JSON.parse(message.data) as GoogleStreamPayload;
      } catch {
        continue;
      }
      if (payload.error?.message) {
        throw new ProviderRequestError(redactSecrets(payload.error.message, 320), {
          code: "provider_error",
          status: 502,
        });
      }
      const text =
        payload.candidates?.[0]?.content?.parts
          ?.filter((part) => !part.thought)
          .map((part) => part.text ?? "")
          .join("") ?? "";
      if (text) yield { text };
      if (payload.usageMetadata) {
        yield usageFromGoogle(payload.usageMetadata);
      }
    }
  },

  async testModel(provider, apiKey, model, signal) {
    const base = ensureHttpsBase(normalizeBaseUrl(provider.type, provider.base_url));
    const modelId = model.replace(/^models\//, "");
    const response = await providerFetch(
      endpoint(base, `models/${encodeURIComponent(modelId)}:generateContent`),
      {
        method: "POST",
        headers: {
          "x-goog-api-key": apiKey,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: "Reply with OK." }] }],
          generationConfig: { maxOutputTokens: 16 },
        }),
      },
      45_000,
      signal,
    );
    await assertOkResponse(response, model);
  },
};

function usageFromGoogle(metadata?: GoogleStreamPayload["usageMetadata"]): {
  usage: NonNullable<StreamDelta["usage"]>;
} {
  return {
    usage: {
      promptTokens: metadata?.promptTokenCount,
      completionTokens: metadata?.candidatesTokenCount,
      totalTokens: metadata?.totalTokenCount,
    },
  };
}

export function adapterForType(type: ProviderRecord["type"]): ChatAdapter {
  switch (type) {
    case "openrouter":
    case "openai":
    case "openai-compatible":
      return openAIChatAdapter;
    case "anthropic":
      return anthropicChatAdapter;
    case "google":
      return googleChatAdapter;
    default:
      throw new ProviderRequestError("Unsupported provider type.", {
        code: "unsupported_provider",
        status: 400,
      });
  }
}

export function providerErrorStatusText(error: unknown): string {
  if (error instanceof ProviderRequestError) {
    return error.message;
  }
  if (error instanceof Error) {
    return providerErrorMessage(error.message, 0);
  }
  return "The provider request failed.";
}
