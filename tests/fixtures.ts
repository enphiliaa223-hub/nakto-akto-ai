import type { ProviderRecord } from "../server/providers/types";

export function makeProvider(
  overrides: Partial<ProviderRecord> = {},
): ProviderRecord {
  return {
    id: "11111111-1111-1111-1111-111111111111",
    user_id: "22222222-2222-2222-2222-222222222222",
    name: "Test provider",
    type: "openai",
    base_url: "https://api.openai.com/v1",
    encrypted_api_key: "",
    api_key_hint: "••••••••••1234",
    encryption_key_fingerprint: null,
    default_model: null,
    manual_models: [],
    supports_reasoning: false,
    models_cache: [],
    models_cached_at: null,
    enabled: true,
    last_test_status: null,
    last_tested_at: null,
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

export const TEST_ENCRYPTION_KEY = Buffer.alloc(32, 0x2a).toString("base64");
