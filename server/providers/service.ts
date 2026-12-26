import type {
  ProviderModel,
  ProviderSummary,
  ProviderTestResult,
  ProviderTestStatus,
  ProviderType,
} from "../../shared/types.js";
import { readEnv } from "../env.js";
import { decryptCredential, encryptCredential, keyFingerprint } from "../crypto.js";
import { ApiError, ProviderRequestError } from "../errors.js";
import { redactSecrets, safeLog } from "../redact.js";
import { getAdminClient } from "../supabase.js";
import { fetchProviderCatalog } from "./catalog.js";
import { adapterForType } from "./chat.js";
import { mapProviderErrorToTestResult } from "./test-status.js";
import { manualModel, modelForRequest } from "./reasoning.js";
import type { ProviderRecord } from "./types.js";
import { assertPublicProviderUrl, normalizeBaseUrl } from "./url.js";

const PROVIDER_COLUMNS =
  "id,user_id,name,type,base_url,encrypted_api_key,api_key_hint,encryption_key_fingerprint,default_model,manual_models,supports_reasoning,models_cache,models_cached_at,enabled,last_test_status,last_tested_at,created_at,updated_at";

export function mapProviderSummary(row: ProviderRecord): ProviderSummary {
  const models = row.models_cache ?? [];
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    baseUrl: row.base_url,
    enabled: row.enabled,
    hasKey: Boolean(row.encrypted_api_key),
    keyHint: row.api_key_hint,
    defaultModel: row.default_model,
    manualModels: row.manual_models ?? [],
    supportsReasoning: Boolean(row.supports_reasoning),
    modelCount:
      models.length > 0 || (row.manual_models?.length ?? 0) > 0
        ? new Set([
            ...models.map((model) => model.id),
            ...(row.manual_models ?? []),
          ]).size
        : null,
    modelsCachedAt: row.models_cached_at,
    lastTestStatus: row.last_test_status,
    lastTestedAt: row.last_tested_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function listProviders(ownerId: string): Promise<ProviderSummary[]> {
  const admin = getAdminClient();
  const { data, error } = await admin
    .from("provider_configs")
    .select(PROVIDER_COLUMNS)
    .eq("user_id", ownerId)
    .order("created_at", { ascending: true });
  if (error) {
    safeLog("error", "Failed to list providers", { code: error.code });
    throw new ApiError(500, "database_error", "Could not load provider configurations.");
  }
  return ((data ?? []) as unknown as ProviderRecord[]).map(mapProviderSummary);
}

export async function getProviderRecord(
  ownerId: string,
  id: string,
): Promise<ProviderRecord> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    throw new ApiError(404, "provider_not_found", "Provider not found.");
  }
  const admin = getAdminClient();
  const { data, error } = await admin
    .from("provider_configs")
    .select(PROVIDER_COLUMNS)
    .eq("id", id)
    .eq("user_id", ownerId)
    .maybeSingle();
  if (error) {
    safeLog("error", "Failed to load provider", { code: error.code });
    throw new ApiError(500, "database_error", "Could not load the provider configuration.");
  }
  if (!data) {
    throw new ApiError(404, "provider_not_found", "Provider not found.");
  }
  return data as unknown as ProviderRecord;
}

export function decryptProviderKey(provider: ProviderRecord): string {
  const env = readEnv();
  const currentFingerprint = keyFingerprint(env.CREDENTIAL_ENCRYPTION_KEY);
  if (
    provider.encryption_key_fingerprint &&
    provider.encryption_key_fingerprint !== currentFingerprint
  ) {
    throw new ApiError(
      409,
      "credential_key_mismatch",
      "The saved credential was encrypted with a different key. Restore the original CREDENTIAL_ENCRYPTION_KEY or replace this API key.",
    );
  }
  try {
    return decryptCredential(provider.encrypted_api_key, env.CREDENTIAL_ENCRYPTION_KEY);
  } catch {
    throw new ApiError(
      409,
      "credential_unavailable",
      "The saved credential could not be decrypted. Replace the API key to continue.",
    );
  }
}

export interface CreateProviderInput {
  name: string;
  type: ProviderType;
  apiKey: string;
  baseUrl?: string | null;
  defaultModel?: string | null;
  supportsReasoning?: boolean;
}

export async function createProvider(
  ownerId: string,
  input: CreateProviderInput,
): Promise<ProviderSummary> {
  const env = readEnv();
  const baseUrl = normalizeBaseUrl(input.type, input.baseUrl);
  await assertPublicProviderUrl(baseUrl);
  const encrypted = encryptCredential(input.apiKey, env.CREDENTIAL_ENCRYPTION_KEY);
  const admin = getAdminClient();
  const { data, error } = await admin
    .from("provider_configs")
    .insert({
      user_id: ownerId,
      name: input.name.trim(),
      type: input.type,
      base_url: baseUrl,
      encrypted_api_key: encrypted.ciphertext,
      api_key_hint: encrypted.hint,
      encryption_key_fingerprint: encrypted.keyFingerprint,
      default_model: input.defaultModel?.trim() || null,
      supports_reasoning: input.supportsReasoning ?? false,
    })
    .select(PROVIDER_COLUMNS)
    .single();

  if (error || !data) {
    safeLog("error", "Failed to create provider", { code: error?.code });
    throw new ApiError(500, "database_error", "Could not save the provider configuration.");
  }
  return mapProviderSummary(data as unknown as ProviderRecord);
}

export interface UpdateProviderInput {
  name?: string;
  baseUrl?: string | null;
  apiKey?: string;
  defaultModel?: string | null;
  supportsReasoning?: boolean;
  enabled?: boolean;
  manualModels?: string[];
}

export async function updateProvider(
  ownerId: string,
  id: string,
  input: UpdateProviderInput,
): Promise<ProviderSummary> {
  const provider = await getProviderRecord(ownerId, id);
  const admin = getAdminClient();
  const updates: Record<string, unknown> = {};

  if (input.name !== undefined) updates.name = input.name.trim();
  if (input.baseUrl !== undefined) {
    const baseUrl = normalizeBaseUrl(provider.type, input.baseUrl);
    await assertPublicProviderUrl(baseUrl);
    updates.base_url = baseUrl;
    updates.models_cache = [];
    updates.models_cached_at = null;
  }
  if (input.defaultModel !== undefined) {
    updates.default_model = input.defaultModel?.trim() || null;
  }
  if (input.supportsReasoning !== undefined) {
    updates.supports_reasoning = input.supportsReasoning;
  }
  if (input.enabled !== undefined) updates.enabled = input.enabled;
  if (input.manualModels !== undefined) {
    updates.manual_models = Array.from(
      new Set(
        input.manualModels
          .map((model) => model.trim())
          .filter((model) => model.length > 0 && model.length <= 200),
      ),
    ).slice(0, 100);
  }
  if (input.apiKey !== undefined && input.apiKey.trim()) {
    const env = readEnv();
    const encrypted = encryptCredential(input.apiKey, env.CREDENTIAL_ENCRYPTION_KEY);
    updates.encrypted_api_key = encrypted.ciphertext;
    updates.api_key_hint = encrypted.hint;
    updates.encryption_key_fingerprint = encrypted.keyFingerprint;
    updates.last_test_status = null;
    updates.last_tested_at = null;
    updates.models_cache = [];
    updates.models_cached_at = null;
  }

  if (Object.keys(updates).length === 0) {
    return mapProviderSummary(provider);
  }

  const { data, error } = await admin
    .from("provider_configs")
    .update(updates)
    .eq("id", id)
    .eq("user_id", ownerId)
    .select(PROVIDER_COLUMNS)
    .single();

  if (error || !data) {
    safeLog("error", "Failed to update provider", { code: error?.code });
    throw new ApiError(500, "database_error", "Could not update the provider configuration.");
  }
  return mapProviderSummary(data as unknown as ProviderRecord);
}

export async function deleteProvider(ownerId: string, id: string): Promise<void> {
  await getProviderRecord(ownerId, id);
  const admin = getAdminClient();
  const { error } = await admin
    .from("provider_configs")
    .delete()
    .eq("id", id)
    .eq("user_id", ownerId);
  if (error) {
    safeLog("error", "Failed to delete provider", { code: error.code });
    throw new ApiError(500, "database_error", "Could not delete the provider configuration.");
  }
}

async function saveTestStatus(
  ownerId: string,
  id: string,
  status: ProviderTestStatus,
): Promise<void> {
  const admin = getAdminClient();
  await admin
    .from("provider_configs")
    .update({ last_test_status: status, last_tested_at: new Date().toISOString() })
    .eq("id", id)
    .eq("user_id", ownerId);
}

async function cacheModels(
  ownerId: string,
  id: string,
  models: ProviderModel[],
): Promise<string> {
  const now = new Date().toISOString();
  const admin = getAdminClient();
  const { error } = await admin
    .from("provider_configs")
    .update({ models_cache: models, models_cached_at: now })
    .eq("id", id)
    .eq("user_id", ownerId);
  if (error) {
    safeLog("warn", "Failed to cache provider model catalog", { code: error.code });
  }
  return now;
}

export function mergeManualModels(
  provider: ProviderRecord,
  remote: ProviderModel[],
): ProviderModel[] {
  const existing = new Set(remote.map((model) => model.id));
  const manual = (provider.manual_models ?? [])
    .filter((modelId) => !existing.has(modelId))
    .map((modelId) => manualModel(provider, modelId));
  return [...remote, ...manual].sort((a, b) => a.name.localeCompare(b.name));
}

export async function discoverModels(
  ownerId: string,
  id: string,
  options: { refresh?: boolean } = {},
): Promise<{
  models: ProviderModel[];
  cachedAt: string;
  fromCache: boolean;
  warning?: string;
}> {
  const provider = await getProviderRecord(ownerId, id);
  if (!provider.enabled) {
    throw new ApiError(409, "provider_disabled", "Enable this provider before fetching models.");
  }

  if (!options.refresh && provider.models_cache?.length) {
    return {
      models: mergeManualModels(provider, provider.models_cache),
      cachedAt: provider.models_cached_at ?? provider.updated_at,
      fromCache: true,
    };
  }

  const apiKey = decryptProviderKey(provider);
  const env = readEnv();
  try {
    const remote = await fetchProviderCatalog(provider, apiKey, env.APP_ORIGIN);
    const models = mergeManualModels(provider, remote);
    const cachedAt = await cacheModels(ownerId, id, remote);
    return { models, cachedAt, fromCache: false };
  } catch (error) {
    if (provider.models_cache?.length) {
      return {
        models: mergeManualModels(provider, provider.models_cache),
        cachedAt: provider.models_cached_at ?? provider.updated_at,
        fromCache: true,
        warning: redactSecrets(
          error instanceof Error ? error.message : "Model refresh failed.",
        ),
      };
    }
    throw error;
  }
}

export async function testDraftProviderConnection(
  ownerId: string,
  input: CreateProviderInput,
): Promise<ProviderTestResult> {
  const testedAt = new Date().toISOString();
  const baseUrl = normalizeBaseUrl(input.type, input.baseUrl);
  await assertPublicProviderUrl(baseUrl);
  const now = new Date().toISOString();
  const draft: ProviderRecord = {
    id: "00000000-0000-0000-0000-000000000000",
    user_id: ownerId,
    name: input.name,
    type: input.type,
    base_url: baseUrl,
    encrypted_api_key: "",
    api_key_hint: null,
    encryption_key_fingerprint: null,
    default_model: null,
    manual_models: [],
    supports_reasoning: input.supportsReasoning ?? false,
    models_cache: [],
    models_cached_at: null,
    enabled: true,
    last_test_status: null,
    last_tested_at: null,
    created_at: now,
    updated_at: now,
  };

  const env = readEnv();
  try {
    const models = await fetchProviderCatalog(draft, input.apiKey, env.APP_ORIGIN);
    return {
      status: "connected",
      ok: true,
      kind: "connection",
      message: `Credential accepted. ${models.length.toLocaleString()} model${models.length === 1 ? "" : "s"} discovered. Save this provider to keep the configuration.`,
      modelCount: models.length,
      testedAt,
    };
  } catch (error) {
    return mapProviderErrorToTestResult(error, testedAt);
  }
}

export async function testProviderConnection(
  ownerId: string,
  id: string,
): Promise<ProviderTestResult> {
  const provider = await getProviderRecord(ownerId, id);
  const testedAt = new Date().toISOString();

  if (!provider.encrypted_api_key) {
    const result: ProviderTestResult = {
      status: "configuration_incomplete",
      ok: false,
      kind: "connection",
      message: "Add an API key before testing this provider.",
      testedAt,
    };
    await saveTestStatus(ownerId, id, result.status);
    return result;
  }

  try {
    const apiKey = decryptProviderKey(provider);
    const env = readEnv();
    const models = await fetchProviderCatalog(provider, apiKey, env.APP_ORIGIN);
    await cacheModels(ownerId, id, models);
    await saveTestStatus(ownerId, id, "connected");
    return {
      status: "connected",
      ok: true,
      kind: "connection",
      message: `Credential accepted. ${models.length.toLocaleString()} model${models.length === 1 ? "" : "s"} discovered.`,
      modelCount: models.length,
      testedAt,
    };
  } catch (error) {
    const result = mapProviderErrorToTestResult(error, testedAt);
    await saveTestStatus(ownerId, id, result.status);
    return result;
  }
}

export async function testProviderModel(
  ownerId: string,
  id: string,
  modelId: string,
): Promise<ProviderTestResult> {
  const provider = await getProviderRecord(ownerId, id);
  const testedAt = new Date().toISOString();

  if (!provider.enabled) {
    return {
      status: "configuration_incomplete",
      ok: false,
      kind: "model",
      message: "Enable this provider before testing a model.",
      testedModel: modelId,
      testedAt,
    };
  }

  try {
    const apiKey = decryptProviderKey(provider);
    const adapter = adapterForType(provider.type);
    if (!adapter.testModel) {
      throw new ProviderRequestError("Model testing is not supported for this provider.", {
        code: "test_unsupported",
        status: 422,
      });
    }
    const known = modelForRequest(provider, modelId);
    if (
      provider.type === "openrouter" &&
      !known &&
      !provider.manual_models?.includes(modelId)
    ) {
      throw new ProviderRequestError(
        "The model is not present in the fetched catalog or manual model list.",
        { code: "model_unavailable", status: 404 },
      );
    }
    await adapter.testModel(provider, apiKey, modelId);
    return {
      status: "connected",
      ok: true,
      kind: "model",
      message: "The provider accepted a minimal generation request for this model.",
      testedModel: modelId,
      testedAt,
    };
  } catch (error) {
    const result = mapProviderErrorToTestResult(error, testedAt);
    return { ...result, kind: "model", testedModel: modelId };
  }
}
