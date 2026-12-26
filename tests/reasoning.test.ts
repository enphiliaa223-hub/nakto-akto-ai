import { describe, expect, it } from "vitest";
import type { ProviderModel } from "../shared/types";
import { resolveReasoning } from "../server/providers/reasoning";
import { makeProvider } from "./fixtures";

const openRouterModel: ProviderModel = {
  id: "openai/gpt-5",
  name: "GPT-5",
  providerId: "11111111-1111-1111-1111-111111111111",
  providerName: "OpenRouter",
  providerType: "openrouter",
  supportedReasoningEfforts: ["low", "high"],
  capabilities: {
    reasoning: true,
    reasoningMode: "openrouter-effort",
    vision: true,
    tools: true,
    streaming: true,
  },
  source: "remote",
};

describe("reasoning preset mapping", () => {
  it("sends documented OpenRouter effort levels", () => {
    const provider = makeProvider({
      type: "openrouter",
      models_cache: [openRouterModel],
    });
    const result = resolveReasoning(provider, "openai/gpt-5", "high");
    expect(result.applied).toBe(true);
    expect(result.mode).toBe("openrouter-effort");
    expect(result.params).toEqual({ reasoning: { effort: "high", exclude: true } });
  });

  it("does not send an OpenRouter effort the model does not list", () => {
    const provider = makeProvider({
      type: "openrouter",
      models_cache: [openRouterModel],
    });
    const result = resolveReasoning(provider, "openai/gpt-5", "max");
    expect(result.applied).toBe(false);
    expect(result.params).toEqual({});
    expect(result.note).toContain("MAX");
  });

  it("maps OpenAI presets to reasoning_effort only for reasoning models", () => {
    const provider = makeProvider({ type: "openai" });
    expect(resolveReasoning(provider, "gpt-5", "low").params).toEqual({
      reasoning_effort: "low",
    });
    expect(resolveReasoning(provider, "gpt-5", "high").params).toEqual({
      reasoning_effort: "medium",
    });
    expect(resolveReasoning(provider, "gpt-5", "max").params).toEqual({
      reasoning_effort: "high",
    });
    const standard = resolveReasoning(provider, "gpt-4o", "high");
    expect(standard.applied).toBe(false);
    expect(standard.params).toEqual({});
    expect(standard.mode).toBe("none");
  });

  it("maps Anthropic presets to extended-thinking budgets", () => {
    const provider = makeProvider({ type: "anthropic" });
    const high = resolveReasoning(provider, "claude-sonnet-4-5", "high");
    expect(high.params).toEqual({
      thinking: { type: "enabled", budget_tokens: 4096 },
    });
    expect(high.maxTokens).toBe(8192);

    const max = resolveReasoning(provider, "claude-sonnet-4-5", "max");
    expect(max.params).toEqual({
      thinking: { type: "enabled", budget_tokens: 12_000 },
    });
    expect(max.maxTokens).toBe(16_096);
  });

  it("maps Google presets to thinking budgets", () => {
    const provider = makeProvider({ type: "google" });
    const high = resolveReasoning(provider, "gemini-2.5-pro", "high");
    expect(high.params).toEqual({
      thinkingConfig: { thinkingBudget: 8192 },
    });
    expect(high.maxTokens).toBe(32_768);

    const low = resolveReasoning(provider, "gemini-2.5-pro", "low");
    expect(low.params).toEqual({
      thinkingConfig: { thinkingBudget: 1024 },
    });
  });

  it("honors the OpenAI-compatible capability override", () => {
    const enabled = makeProvider({
      type: "openai-compatible",
      supports_reasoning: true,
    });
    expect(resolveReasoning(enabled, "custom-reasoner", "high").params).toEqual({
      reasoning_effort: "medium",
    });

    const disabled = makeProvider({
      type: "openai-compatible",
      supports_reasoning: false,
    });
    expect(resolveReasoning(disabled, "custom-reasoner", "high").applied).toBe(false);
  });
});
