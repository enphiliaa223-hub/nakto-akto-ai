import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, ProviderRequestError } from "../server/errors";
import { adapterForType, openAIChatAdapter } from "../server/providers/chat";
import {
  mapAnthropicModel,
  mapGoogleModel,
  mapOpenAIModel,
  mapOpenRouterModel,
} from "../server/providers/catalog";
import {
  iterateSse,
  mapHttpStatusToProviderError,
  parseUsage,
  providerErrorMessage,
} from "../server/providers/http";
import { mapProviderErrorToTestResult } from "../server/providers/test-status";
import { makeProvider } from "./fixtures";

describe("provider catalog normalization", () => {
  it("maps OpenRouter metadata, pricing, and capabilities", () => {
    const provider = makeProvider({ type: "openrouter", name: "OpenRouter" });
    const model = mapOpenRouterModel(
      {
        id: "vendor/model",
        name: "Vendor Model",
        context_length: 128_000,
        architecture: { input_modalities: ["text", "image"] },
        pricing: { prompt: "0.000001", completion: "0.0000025" },
        supported_parameters: ["reasoning", "tools"],
        reasoning: { supported_efforts: ["low", "high"] },
        top_provider: { max_completion_tokens: 32_000 },
      },
      provider,
    );

    expect(model.id).toBe("vendor/model");
    expect(model.name).toBe("Vendor Model");
    expect(model.contextLength).toBe(128_000);
    expect(model.maxOutputTokens).toBe(32_000);
    expect(model.pricing?.prompt).toBe("1");
    expect(model.pricing?.completion).toBe("2.5");
    expect(model.capabilities.reasoning).toBe(true);
    expect(model.capabilities.vision).toBe(true);
    expect(model.capabilities.tools).toBe(true);
    expect(model.supportedReasoningEfforts).toEqual(["low", "high"]);
    expect(model.source).toBe("remote");
  });

  it("normalizes OpenAI, Anthropic, and Google model identifiers", () => {
    const openai = mapOpenAIModel(
      { id: "gpt-5" },
      makeProvider({ type: "openai" }),
    );
    expect(openai.name).toBe("gpt-5");
    expect(openai.capabilities.reasoning).toBe(true);

    const anthropic = mapAnthropicModel(
      { id: "claude-sonnet-4-5", display_name: "Claude Sonnet 4.5" },
      makeProvider({ type: "anthropic" }),
    );
    expect(anthropic.name).toBe("Claude Sonnet 4.5");
    expect(anthropic.capabilities.reasoning).toBe(true);

    const google = mapGoogleModel(
      {
        name: "models/gemini-2.5-pro",
        displayName: "Gemini 2.5 Pro",
        inputTokenLimit: 1_048_576,
        thinking: true,
      },
      makeProvider({ type: "google" }),
    );
    expect(google.id).toBe("gemini-2.5-pro");
    expect(google.name).toBe("Gemini 2.5 Pro");
    expect(google.capabilities.reasoning).toBe(true);
    expect(google.contextLength).toBe(1_048_576);
  });
});

describe("provider error normalization", () => {
  const testedAt = "2026-01-01T00:00:00.000Z";

  it("maps credential failures", () => {
    const result = mapProviderErrorToTestResult(
      new ProviderRequestError("rejected", {
        code: "invalid_credentials",
        providerStatus: 401,
      }),
      testedAt,
    );
    expect(result).toMatchObject({
      status: "invalid_credentials",
      ok: false,
      httpStatus: 401,
      testedAt,
    });
  });

  it("maps rate limits and unavailable endpoints", () => {
    expect(
      mapProviderErrorToTestResult(
        new ProviderRequestError("slow down", {
          code: "rate_limited",
          providerStatus: 429,
        }),
        testedAt,
      ).status,
    ).toBe("rate_limited");

    expect(
      mapProviderErrorToTestResult(
        new ProviderRequestError("missing", {
          code: "invalid_endpoint",
          providerStatus: 404,
        }),
        testedAt,
      ).status,
    ).toBe("invalid_endpoint");
  });

  it("maps key-rotation problems to configuration_incomplete", () => {
    const result = mapProviderErrorToTestResult(
      new ApiError(409, "credential_key_mismatch", "Wrong encryption key."),
      testedAt,
    );
    expect(result.status).toBe("configuration_incomplete");
    expect(result.ok).toBe(false);
  });

  it("returns inconclusive for unknown failures", () => {
    const result = mapProviderErrorToTestResult(new Error("boom"), testedAt);
    expect(result.status).toBe("inconclusive");
  });

  it("maps HTTP statuses to retryable provider errors", () => {
    expect(mapHttpStatusToProviderError(401, "").code).toBe("invalid_credentials");
    expect(mapHttpStatusToProviderError(404, "").code).toBe("invalid_endpoint");
    expect(mapHttpStatusToProviderError(404, "", "gpt-5").code).toBe(
      "model_unavailable",
    );
    expect(mapHttpStatusToProviderError(429, "").retryable).toBe(true);
    expect(mapHttpStatusToProviderError(503, "").code).toBe("provider_unavailable");
    expect(mapHttpStatusToProviderError(422, "bad").code).toBe("provider_rejected");
  });

  it("sanitizes provider error bodies", () => {
    expect(
      providerErrorMessage(
        JSON.stringify({ error: { message: "Bad key sk-abcdefghijklmnop" } }),
        401,
      ),
    ).toBe("Bad key [redacted]");
    expect(providerErrorMessage("plain failure", 500)).toBe("plain failure");
  });
});

describe("usage and SSE parsing", () => {
  it("parses OpenAI and Anthropic usage shapes", () => {
    expect(
      parseUsage({ prompt_tokens: 10, completion_tokens: 4, total_tokens: 14 }),
    ).toEqual({ promptTokens: 10, completionTokens: 4, totalTokens: 14 });
    expect(parseUsage({ input_tokens: 5, output_tokens: 3 })).toEqual({
      promptTokens: 5,
      completionTokens: 3,
      totalTokens: 8,
    });
    expect(parseUsage(null)).toBeNull();
    expect(parseUsage({})).toBeNull();
  });

  it("parses multi-line SSE events and CRLF framing", async () => {
    const response = new Response(
      "event: delta\r\ndata: one\r\ndata: two\r\n\r\ndata: [DONE]\r\n\r\n",
      { headers: { "content-type": "text/event-stream" } },
    );
    const events = [];
    for await (const message of iterateSse(response)) {
      events.push(message);
    }
    expect(events).toEqual([
      { event: "delta", data: "one\ntwo" },
      { event: null, data: "[DONE]" },
    ]);
  });

  it("throws for a missing response body", async () => {
    const response = new Response(null, { status: 204 });
    await expect(
      (async () => {
        for await (const message of iterateSse(response)) {
          // Exhaust the generator; the call throws before any message arrives.
          void message;
        }
      })(),
    ).rejects.toThrow(/no response stream/i);
  });
});

describe("OpenAI adapter streaming", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("streams deltas, usage, and documented reasoning effort", async () => {
    const sse = [
      'data: {"choices":[{"delta":{"content":"Hel"}}]}',
      "",
      'data: {"choices":[{"delta":{"content":"lo"}}]}',
      "",
      'data: {"choices":[],"usage":{"prompt_tokens":3,"completion_tokens":2,"total_tokens":5}}',
      "",
      "data: [DONE]",
      "",
      "",
    ].join("\n");

    const fetchMock = vi.fn(async () =>
      new Response(sse, {
        status: 200,
        headers: { "content-type": "text/event-stream" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const provider = makeProvider({
      type: "openai",
      base_url: "https://api.openai.com/v1",
    });
    const controller = new AbortController();
    const deltas = [];
    for await (const delta of openAIChatAdapter.streamChat(provider, "sk-test", {
      model: "gpt-5",
      messages: [{ role: "user", content: "Hello" }],
      reasoningPreset: "high",
      maxOutputTokens: 2048,
      signal: controller.signal,
    })) {
      deltas.push(delta);
    }

    expect(deltas).toEqual([
      { text: "Hel" },
      { text: "lo" },
      {
        usage: {
          promptTokens: 3,
          completionTokens: 2,
          totalTokens: 5,
        },
      },
    ]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe("https://api.openai.com/v1/chat/completions");
    expect(init.method).toBe("POST");
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(body.model).toBe("gpt-5");
    expect(body.stream).toBe(true);
    expect(body.reasoning_effort).toBe("medium");
    expect(body.stream_options).toEqual({ include_usage: true });
    expect((init.headers as Record<string, string>).Authorization).toBe(
      "Bearer sk-test",
    );
  });

  it("selects the correct adapter for every provider type", () => {
    expect(adapterForType("openrouter")).toBe(openAIChatAdapter);
    expect(adapterForType("openai")).toBe(openAIChatAdapter);
    expect(adapterForType("openai-compatible")).toBe(openAIChatAdapter);
    expect(adapterForType("anthropic")).not.toBe(openAIChatAdapter);
    expect(adapterForType("google")).not.toBe(openAIChatAdapter);
  });
});
