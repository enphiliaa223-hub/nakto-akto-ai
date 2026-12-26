import { Agent, fetch as undiciFetch } from "undici";
import { ProviderRequestError } from "../errors.js";
import { redactSecrets } from "../redact.js";
import {
  assertPublicProviderUrl,
  privateProviderHostsAllowed,
  safeLookup,
} from "./url.js";

export const PROVIDER_TIMEOUT_MS = 120_000;
const ERROR_BODY_LIMIT = 24_000;
const JSON_BODY_LIMIT = 2 * 1024 * 1024;
const STREAM_BODY_LIMIT = 8 * 1024 * 1024;

const nativeFetch = globalThis.fetch;

/**
 * Requests to provider hosts always use a dispatcher that re-checks every
 * resolved address at connect time. Tests replace `globalThis.fetch`, in which
 * case that implementation is used instead.
 */
let safeDispatcher: Agent | undefined;
function providerDispatcher(): Agent | undefined {
  if (privateProviderHostsAllowed()) return undefined;
  safeDispatcher ??= new Agent({ connect: { lookup: safeLookup } });
  return safeDispatcher;
}

function resolveFetch(): typeof fetch {
  if (globalThis.fetch !== nativeFetch) return globalThis.fetch;
  return undiciFetch as unknown as typeof fetch;
}

export async function readTextLimited(
  response: Response,
  limit = ERROR_BODY_LIMIT,
): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder();
  let text = "";
  let finished = false;
  while (!finished) {
    const { done, value } = await reader.read();
    if (done) break;
    text += decoder.decode(value, { stream: true });
    if (text.length >= limit) {
      finished = true;
      await reader.cancel().catch(() => undefined);
    }
  }
  text += decoder.decode();
  return text;
}

export function mapHttpStatusToProviderError(
  status: number,
  message: string,
  model?: string,
): ProviderRequestError {
  if (status === 401 || status === 403) {
    return new ProviderRequestError(
      "The provider rejected the saved credential. Check the API key and permissions.",
      { providerStatus: status, code: "invalid_credentials", status: 401 },
    );
  }
  if (status === 404) {
    return new ProviderRequestError(
      model
        ? "The provider could not find this model or endpoint."
        : "The provider endpoint was not found. Check the base URL.",
      {
        providerStatus: status,
        code: model ? "model_unavailable" : "invalid_endpoint",
        status: 404,
      },
    );
  }
  if (status === 400 || status === 422) {
    return new ProviderRequestError(
      message || "The provider rejected the request parameters.",
      { providerStatus: status, code: "provider_rejected", status: 422 },
    );
  }
  if (status === 408 || status === 504) {
    return new ProviderRequestError(
      "The provider took too long to respond.",
      { providerStatus: status, code: "provider_timeout", status: 504, retryable: true },
    );
  }
  if (status === 429) {
    return new ProviderRequestError(
      "The provider rate limit was reached. Try again shortly.",
      { providerStatus: status, code: "rate_limited", status: 429, retryable: true },
    );
  }
  if (status >= 500) {
    return new ProviderRequestError(
      "The provider is currently unavailable.",
      {
        providerStatus: status,
        code: "provider_unavailable",
        status: 502,
        retryable: true,
      },
    );
  }
  return new ProviderRequestError(
    message || "The provider returned an unexpected response.",
    { providerStatus: status, code: "provider_error", status: 502 },
  );
}

export function providerErrorMessage(raw: string, status: number): string {
  let message = raw;
  try {
    const data = JSON.parse(raw) as {
      error?: { message?: string; code?: string } | string;
      message?: string;
    };
    if (typeof data.error === "string") message = data.error;
    else if (data.error?.message) message = data.error.message;
    else if (data.message) message = data.message;
    else message = raw;
  } catch {
    // Plain text response.
  }
  const sanitized = redactSecrets(message, 320);
  return sanitized || `Provider request failed with status ${status}.`;
}

export async function providerFetch(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  externalSignal?: AbortSignal,
): Promise<Response> {
  const controller = new AbortController();
  let timedOut = false;

  const timeout = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const onAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) controller.abort();
    else externalSignal.addEventListener("abort", onAbort, { once: true });
  }

  try {
    // A replaced global fetch means tests (or an embedding harness) provide the
    // transport. In production this performs the DNS pre-check before connect.
    if (globalThis.fetch === nativeFetch) await assertPublicProviderUrl(url);
    const response = await resolveFetch()(url, {
      ...init,
      signal: controller.signal,
      // Provider APIs never need a redirect. Following one could forward the
      // Authorization header or redirect into a private network.
      redirect: "manual",
      dispatcher: providerDispatcher(),
    } as RequestInit);
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel().catch(() => undefined);
      throw new ProviderRequestError(
        "The provider returned a redirect. Use its final HTTPS base URL instead.",
        { code: "provider_redirect", status: 502 },
      );
    }
    return response;
  } catch (error) {
    if (error instanceof ProviderRequestError) throw error;
    if (externalSignal?.aborted) {
      throw new ProviderRequestError("Generation was stopped.", {
        code: "aborted",
        status: 499,
        retryable: false,
      });
    }
    if (timedOut) {
      throw new ProviderRequestError(
        "The provider did not respond before the request timed out.",
        { code: "provider_timeout", status: 504, retryable: true },
      );
    }
    throw new ProviderRequestError(
      "Could not reach the provider. Check the base URL and network availability.",
      { code: "provider_unreachable", status: 502, retryable: true },
    );
  } finally {
    clearTimeout(timeout);
    externalSignal?.removeEventListener("abort", onAbort);
  }
}

export async function assertOkResponse(
  response: Response,
  model?: string,
): Promise<void> {
  if (response.ok) return;
  const raw = await readTextLimited(response).catch(() => "");
  const message = providerErrorMessage(raw, response.status);
  throw mapHttpStatusToProviderError(response.status, message, model);
}

export async function parseJsonResponse<T>(response: Response): Promise<T> {
  const text = await readTextLimited(response, JSON_BODY_LIMIT);
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new ProviderRequestError(
      "The provider returned a response that was not valid JSON.",
      { code: "invalid_provider_response", status: 502 },
    );
  }
}

export type SseMessage = {
  event: string | null;
  data: string;
};

export async function* iterateSse(
  response: Response,
  signal?: AbortSignal,
): AsyncGenerator<SseMessage, void, void> {
  if (!response.body) {
    throw new ProviderRequestError("The provider returned no response stream.", {
      code: "empty_stream",
      status: 502,
    });
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let receivedBytes = 0;
  let dataLines: string[] = [];
  let eventName: string | null = null;
  const cancelOnAbort = () => {
    void reader.cancel().catch(() => undefined);
  };
  signal?.addEventListener("abort", cancelOnAbort, { once: true });

  try {
    while (true) {
      if (signal?.aborted) {
        throw new ProviderRequestError("Generation was stopped.", {
          code: "aborted",
          status: 499,
        });
      }
      const { done, value } = await reader.read();
      if (done) break;
      receivedBytes += value.byteLength;
      if (receivedBytes > STREAM_BODY_LIMIT) {
        throw new ProviderRequestError(
          "The provider response exceeded the allowed size.",
          { code: "provider_response_too_large", status: 502 },
        );
      }
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");

      let boundary = buffer.indexOf("\n\n");
      while (boundary !== -1) {
        const block = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        const lines = block.split("\n");
        for (const line of lines) {
          if (line.startsWith("event:")) {
            eventName = line.slice(6).trim();
          } else if (line.startsWith("data:")) {
            dataLines.push(line.slice(5).trimStart());
          }
        }
        if (dataLines.length > 0) {
          yield { event: eventName, data: dataLines.join("\n") };
        }
        dataLines = [];
        eventName = null;
        boundary = buffer.indexOf("\n\n");
      }
    }

    if (buffer.trim()) {
      for (const line of buffer.split("\n")) {
        if (line.startsWith("data:")) dataLines.push(line.slice(5).trimStart());
      }
      if (dataLines.length > 0) {
        yield { event: eventName, data: dataLines.join("\n") };
      }
    }
  } finally {
    signal?.removeEventListener("abort", cancelOnAbort);
    await reader.cancel().catch(() => undefined);
  }
}

export function parseUsage(raw: unknown): {
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
} | null {
  if (!raw || typeof raw !== "object") return null;
  const usage = raw as Record<string, unknown>;
  const asNumber = (value: unknown) =>
    typeof value === "number" && Number.isFinite(value) ? value : undefined;
  const prompt = asNumber(usage.prompt_tokens) ?? asNumber(usage.input_tokens);
  const completion =
    asNumber(usage.completion_tokens) ?? asNumber(usage.output_tokens);
  const total = asNumber(usage.total_tokens);
  if (prompt === undefined && completion === undefined && total === undefined) {
    return null;
  }
  return {
    promptTokens: prompt,
    completionTokens: completion,
    totalTokens: total ?? (prompt ?? 0) + (completion ?? 0),
  };
}
