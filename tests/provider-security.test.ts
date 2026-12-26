import { describe, expect, it } from "vitest";
import type { ProviderModel } from "../shared/types";
import type { ProviderRecord } from "../server/providers/types";
import { mapProviderSummary, mergeManualModels } from "../server/providers/service";

function record(overrides: Partial<ProviderRecord> = {}): ProviderRecord {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    user_id: "22222222-2222-4222-8222-222222222222",
    name: "OpenRouter",
    type: "openrouter",
    base_url: null,
    encrypted_api_key: "akto:v1:super-secret-ciphertext",
    api_key_hint: "••••••••••abcd",
    encryption_key_fingerprint: "0123456789ab",
    default_model: "openai/gpt-5",
    manual_models: ["custom/model"],
    supports_reasoning: true,
    models_cache: [],
    models_cached_at: null,
    enabled: true,
    last_test_status: "connected",
    last_tested_at: "2026-10-22T00:00:00.000Z",
    created_at: "2026-10-22T00:00:00.000Z",
    updated_at: "2026-10-22T00:00:00.000Z",
    ...overrides,
  };
}

function model(id: string): ProviderModel {
  return {
    id,
    name: id,
    providerId: "11111111-1111-4111-8111-111111111111",
    providerName: "OpenRouter",
    providerType: "openrouter",
    capabilities: {
      reasoning: true,
      reasoningMode: "openrouter-effort",
      vision: false,
      tools: true,
      streaming: true,
    },
    source: "remote",
  };
}

describe("provider manager response safety", () => {
  it("never returns ciphertext or a full API key to the client", () => {
    const summary = mapProviderSummary(record());
    const serialized = JSON.stringify(summary);
    expect(serialized).not.toContain("akto:v1:");
    expect(serialized).not.toContain("super-secret-ciphertext");
    expect(serialized).not.toContain("encrypted_api_key");
    expect(summary.keyHint).toBe("••••••••••abcd");
    expect(summary.hasKey).toBe(true);
  });

  it("counts cached and manual models without duplicates", () => {
    const summary = mapProviderSummary(
      record({
        models_cache: [model("a"), model("b")],
        manual_models: ["b", "manual/c"],
      }),
    );
    expect(summary.modelCount).toBe(3);
  });

  it("merges manual models without duplicating remote entries", () => {
    const merged = mergeManualModels(
      record({ manual_models: ["a", "manual/c"] }),
      [model("a")],
    );
    expect(merged.map((entry) => entry.id).sort()).toEqual(["a", "manual/c"]);
    expect(merged.find((entry) => entry.id === "manual/c")?.source).toBe("manual");
  });

  it("reports an unknown key state when no credential is stored", () => {
    const summary = mapProviderSummary(
      record({ encrypted_api_key: "", api_key_hint: null }),
    );
    expect(summary.hasKey).toBe(false);
    expect(summary.keyHint).toBeNull();
  });
});
