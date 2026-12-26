import { useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  CircleHelp,
  Eye,
  EyeOff,
  KeyRound,
  Plug,
  ShieldCheck,
  TriangleAlert,
} from "lucide-react";
import type {
  ProviderSummary,
  ProviderTestResult,
  ProviderType,
} from "../../../shared/types";
import { PROVIDER_LABELS } from "../../lib/config";
import { apiRequest } from "../../lib/api";
import { friendlyError } from "../../lib/errors";
import { Modal } from "../ui/Modal";
import { Spinner } from "../ui/Loading";
import { useToast } from "../../context/ToastContext";
import {
  PROVIDER_BASE_URL_PLACEHOLDERS,
  PROVIDER_PRESETS,
  PROVIDER_TYPE_HINTS,
} from "./provider-meta";

const TYPES: ProviderType[] = [
  "openrouter",
  "openai",
  "openai-compatible",
  "anthropic",
  "google",
];

function TestResultBlock({ result }: { result: ProviderTestResult }) {
  const success = result.ok;
  const Icon = success
    ? CheckCircle2
    : result.status === "inconclusive"
      ? CircleHelp
      : result.status === "configuration_incomplete"
        ? AlertCircle
        : TriangleAlert;
  return (
    <div
      className={
        success
          ? "rounded-lg border border-emerald-400/15 bg-emerald-400/[0.05] px-3.5 py-3"
          : "rounded-lg border border-amber-400/15 bg-amber-400/[0.05] px-3.5 py-3"
      }
      role="status"
    >
      <div className="flex gap-2.5">
        <Icon
          size={15}
          className={
            success
              ? "mt-0.5 shrink-0 text-emerald-400"
              : "mt-0.5 shrink-0 text-amber-400"
          }
        />
        <div className="min-w-0">
          <p
            className={
              success
                ? "text-[11.5px] font-semibold text-emerald-200"
                : "text-[11.5px] font-semibold text-amber-200"
            }
          >
            {success ? "Connection verified" : "Connection test did not pass"}
          </p>
          <p className="mt-0.5 text-[11px] leading-relaxed text-mist-400">
            {result.message}
          </p>
        </div>
      </div>
    </div>
  );
}

export function ProviderFormModal({
  open,
  provider,
  onClose,
  onSaved,
}: {
  open: boolean;
  provider: ProviderSummary | null;
  onClose: () => void;
  onSaved: (provider: ProviderSummary) => void;
}) {
  const toast = useToast();
  const isEdit = Boolean(provider);
  const [type, setType] = useState<ProviderType>(provider?.type ?? "openrouter");
  const [name, setName] = useState(provider?.name ?? "");
  const [apiKey, setApiKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [baseUrl, setBaseUrl] = useState(provider?.baseUrl ?? "");
  const [defaultModel, setDefaultModel] = useState(provider?.defaultModel ?? "");
  const [supportsReasoning, setSupportsReasoning] = useState(
    provider?.supportsReasoning ?? false,
  );
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<ProviderTestResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [presetId, setPresetId] = useState<string | null>(null);

  const activePreset = PROVIDER_PRESETS.find((preset) => preset.id === presetId) ?? null;

  const applyPreset = (preset: (typeof PROVIDER_PRESETS)[number]) => {
    setPresetId(preset.id);
    setType(preset.type);
    setName(preset.name);
    setBaseUrl(preset.baseUrl);
    setTestResult(null);
    setError(null);
  };

  const needsBaseUrl = type === "openai-compatible" && !baseUrl.trim();
  const canSave =
    name.trim().length >= 2 &&
    (isEdit || apiKey.trim().length >= 4) &&
    !needsBaseUrl &&
    !saving &&
    !testing;

  const buildPayload = () => ({
    name: name.trim(),
    type,
    apiKey: apiKey.trim(),
    baseUrl: baseUrl.trim() || null,
    defaultModel: defaultModel.trim() || null,
    supportsReasoning:
      type === "openrouter" || type === "openai-compatible"
        ? supportsReasoning
        : false,
  });

  const validate = (): boolean => {
    if (name.trim().length < 2) {
      setError("Give this provider a name with at least two characters.");
      return false;
    }
    if (!isEdit && apiKey.trim().length < 4) {
      setError("Enter the API key issued by the provider.");
      return false;
    }
    if (needsBaseUrl) {
      setError("An HTTPS base URL is required for OpenAI-compatible providers.");
      return false;
    }
    return true;
  };

  const handleTest = async () => {
    setError(null);
    setTestResult(null);
    if (!isEdit && apiKey.trim().length < 4) {
      setError("Enter an API key before testing this provider.");
      return;
    }
    if (needsBaseUrl) {
      setError("Enter an HTTPS base URL before testing this provider.");
      return;
    }
    setTesting(true);
    try {
      const result = apiKey.trim()
        ? await apiRequest<{ result: ProviderTestResult }>("/providers/test-draft", {
            method: "POST",
            body: JSON.stringify(buildPayload()),
          })
        : await apiRequest<{ result: ProviderTestResult }>(
            `/providers/${provider!.id}/test`,
            { method: "POST" },
          );
      setTestResult(result.result);
    } catch (testError) {
      setError(friendlyError(testError));
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async () => {
    setError(null);
    if (!validate()) return;
    setSaving(true);
    try {
      const payload = buildPayload();
      if (isEdit) {
        const response = await apiRequest<{ provider: ProviderSummary }>(
          `/providers/${provider!.id}`,
          {
            method: "PATCH",
            body: JSON.stringify({
              name: payload.name,
              baseUrl: payload.baseUrl,
              defaultModel: payload.defaultModel,
              supportsReasoning: payload.supportsReasoning,
              ...(payload.apiKey ? { apiKey: payload.apiKey } : {}),
            }),
          },
        );
        toast.success("Provider updated", "Saved provider settings are active.");
        onSaved(response.provider);
      } else {
        const response = await apiRequest<{ provider: ProviderSummary }>(
          "/providers",
          {
            method: "POST",
            body: JSON.stringify(payload),
          },
        );
        toast.success("Provider added", "Fetch its models to start chatting.");
        onSaved(response.provider);
      }
    } catch (saveError) {
      setError(friendlyError(saveError));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isEdit ? `Edit ${provider?.name ?? "provider"}` : "Add an AI provider"}
      description={
        isEdit
          ? "Update the endpoint or rotate the credential. The saved key is never shown."
          : "Credentials are encrypted on the server before storage."
      }
      size="lg"
      footer={
        <>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => void handleTest()}
            disabled={testing || saving}
          >
            {testing ? <Spinner size={13} /> : <Plug size={13} />}
            {testing ? "Testing…" : "Test connection"}
          </button>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button
            type="button"
            className="btn-primary"
            onClick={() => void handleSave()}
            disabled={!canSave}
          >
            {saving ? <Spinner size={13} /> : null}
            {isEdit ? "Save changes" : "Add provider"}
          </button>
        </>
      }
    >
      <div className="space-y-5">
        {!isEdit ? (
          <div>
            <span className="label">Quick start</span>
            <div className="flex flex-wrap gap-1.5">
              {PROVIDER_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => applyPreset(preset)}
                  className={
                    presetId === preset.id
                      ? "rounded-full border border-azure-500/45 bg-azure-500/[0.12] px-3 py-1.5 text-[11px] font-semibold text-azure-200 transition-colors"
                      : "rounded-full border border-white/[0.09] bg-white/[0.025] px-3 py-1.5 text-[11px] font-medium text-mist-300 transition-colors hover:border-white/[0.16] hover:bg-white/[0.05] hover:text-mist-100"
                  }
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <p className="mt-2 text-[10.5px] leading-relaxed text-mist-500">
              {activePreset
                ? activePreset.note
                : "Pick a provider to prefill the endpoint, or choose Custom to point AKTO at any OpenAI-compatible API."}
            </p>
          </div>
        ) : null}

        {!isEdit ? (
          <div>
            <span className="label">Provider type</span>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {TYPES.map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => {
                    setType(option);
                    setPresetId(null);
                    setTestResult(null);
                  }}
                  className={
                    type === option
                      ? "rounded-lg border border-azure-500/40 bg-azure-500/[0.1] px-3 py-2.5 text-left transition-colors"
                      : "rounded-lg border border-white/[0.08] bg-white/[0.025] px-3 py-2.5 text-left transition-colors hover:border-white/[0.14] hover:bg-white/[0.045]"
                  }
                >
                  <span
                    className={
                      type === option
                        ? "block text-[11.5px] font-semibold text-azure-200"
                        : "block text-[11.5px] font-semibold text-mist-200"
                    }
                  >
                    {PROVIDER_LABELS[option]}
                  </span>
                </button>
              ))}
            </div>
            <p className="mt-2 text-[10.5px] leading-relaxed text-mist-500">
              {PROVIDER_TYPE_HINTS[type]}
            </p>
          </div>
        ) : (
          <div className="flex items-center justify-between rounded-lg border border-white/[0.07] bg-white/[0.02] px-3.5 py-2.5">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-mist-500">
                Provider type
              </p>
              <p className="mt-0.5 text-[12px] font-medium text-mist-200">
                {PROVIDER_LABELS[provider!.type]}
              </p>
            </div>
            <ShieldCheck size={16} className="text-emerald-400/70" />
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="provider-name" className="label">
              Display name
            </label>
            <input
              id="provider-name"
              className="field"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="e.g. OpenRouter"
              maxLength={60}
              data-autofocus
            />
          </div>
          <div>
            <label htmlFor="provider-default-model" className="label">
              Default model ID <span className="normal-case text-mist-600">(optional)</span>
            </label>
            <input
              id="provider-default-model"
              className="field font-mono text-[12px]"
              value={defaultModel}
              onChange={(event) => setDefaultModel(event.target.value)}
              placeholder="e.g. openai/gpt-5"
              maxLength={200}
              spellCheck={false}
            />
          </div>
        </div>

        <div>
          <label htmlFor="provider-key" className="label">
            API key {isEdit ? <span className="normal-case text-mist-600">(leave blank to keep current)</span> : null}
          </label>
          <div className="relative">
            <KeyRound
              size={14}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-mist-500"
            />
            <input
              id="provider-key"
              type={showKey ? "text" : "password"}
              className="field pl-9 pr-10 font-mono text-[12px]"
              value={apiKey}
              onChange={(event) => {
                setApiKey(event.target.value);
                setTestResult(null);
              }}
              placeholder={isEdit ? `Saved key ${provider?.keyHint ?? "••••"} — enter to replace` : "Paste the provider API key"}
              autoComplete="off"
              spellCheck={false}
            />
            <button
              type="button"
              onClick={() => setShowKey((current) => !current)}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-mist-500 transition-colors hover:bg-white/5 hover:text-mist-200"
              aria-label={showKey ? "Hide API key" : "Show API key"}
            >
              {showKey ? <EyeOff size={14} /> : <Eye size={14} />}
            </button>
          </div>
          <p className="mt-1.5 text-[10.5px] leading-relaxed text-mist-500">
            Sent only to the AKTO server, encrypted with AES-256-GCM, and never
            returned to the browser after saving.
          </p>
        </div>

        <div>
          <label htmlFor="provider-base-url" className="label">
            Base URL{" "}
            {type === "openai-compatible" ? (
              <span className="normal-case text-amber-400/80">(required)</span>
            ) : (
              <span className="normal-case text-mist-600">(optional)</span>
            )}
          </label>
          <input
            id="provider-base-url"
            className="field font-mono text-[12px]"
            value={baseUrl}
            onChange={(event) => {
              setBaseUrl(event.target.value);
              setTestResult(null);
            }}
            placeholder={PROVIDER_BASE_URL_PLACEHOLDERS[type]}
            spellCheck={false}
          />
          <p className="mt-1.5 text-[10.5px] leading-relaxed text-mist-500">
            HTTPS only. Private, loopback, and link-local addresses are rejected.
          </p>
        </div>

        {type === "openrouter" || type === "openai-compatible" ? (
          <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-white/[0.07] bg-white/[0.02] px-3.5 py-3">
            <input
              type="checkbox"
              checked={supportsReasoning}
              onChange={(event) => setSupportsReasoning(event.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-white/20 bg-ink-950 accent-azure-500"
            />
            <span>
              <span className="block text-[11.5px] font-medium text-mist-200">
                This endpoint supports reasoning effort
              </span>
              <span className="mt-0.5 block text-[10.5px] leading-relaxed text-mist-500">
                Only enable this when the provider documents support for{" "}
                <code className="font-mono text-mist-400">reasoning_effort</code> or
                OpenRouter reasoning parameters. AKTO will still respect per-model
                metadata when it is available.
              </span>
            </span>
          </label>
        ) : null}

        {testResult ? <TestResultBlock result={testResult} /> : null}

        {error ? (
          <div
            role="alert"
            className="rounded-lg border border-red-400/15 bg-red-500/[0.06] px-3.5 py-2.5 text-[11.5px] leading-relaxed text-red-300"
          >
            {error}
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
