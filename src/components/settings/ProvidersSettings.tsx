import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  KeyRound,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Wrench,
  Zap,
  Pencil,
} from "lucide-react";
import { clsx } from "clsx";
import type {
  ProviderModel,
  ProviderSummary,
  ProviderTestResult,
} from "../../../shared/types";
import { useProviders } from "../../hooks/queries";
import { apiRequest } from "../../lib/api";
import { friendlyError } from "../../lib/errors";
import { relativeTime, providerAccent, providerMonogram } from "../../lib/models";
import { PROVIDER_LABELS } from "../../lib/config";
import { useToast } from "../../context/ToastContext";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { Spinner } from "../ui/Loading";
import { ProviderFormModal } from "./ProviderFormModal";
import { ManualModelsModal } from "./ManualModelsModal";
import { testStatusMeta } from "./provider-meta";
import {
  Pill,
  SettingsNotice,
  SettingsSection,
  SettingsStack,
  Toggle,
} from "./SettingsUI";

export function ProvidersSettings({ onGoToModels }: { onGoToModels: () => void }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const providersQuery = useProviders();
  const providers = useMemo(
    () => providersQuery.data ?? [],
    [providersQuery.data],
  );

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ProviderSummary | null>(null);
  const [manualTarget, setManualTarget] = useState<ProviderSummary | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ProviderSummary | null>(null);
  const [actionKey, setActionKey] = useState<string | null>(null);

  const sorted = useMemo(
    () =>
      [...providers].sort((a, b) => {
        if (a.enabled !== b.enabled) return a.enabled ? -1 : 1;
        return a.name.localeCompare(b.name);
      }),
    [providers],
  );

  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["providers"] }),
      queryClient.invalidateQueries({ queryKey: ["models"] }),
    ]);
  };

  const openCreate = () => {
    setEditing(null);
    setFormOpen(true);
  };

  const openEdit = (provider: ProviderSummary) => {
    setEditing(provider);
    setFormOpen(true);
  };

  const handleSaved = (provider: ProviderSummary) => {
    setFormOpen(false);
    setManualTarget((current) =>
      current && current.id === provider.id ? provider : current,
    );
    setEditing(null);
    void invalidate();
  };

  const toggleProvider = async (provider: ProviderSummary) => {
    const key = `${provider.id}:toggle`;
    if (actionKey) return;
    setActionKey(key);
    try {
      await apiRequest<{ provider: ProviderSummary }>(`/providers/${provider.id}`, {
        method: "PATCH",
        body: JSON.stringify({ enabled: !provider.enabled }),
      });
      await invalidate();
      toast.success(
        provider.enabled ? "Provider disabled" : "Provider enabled",
        provider.enabled
          ? "Its models are hidden from chat until re-enabled."
          : "Its cached models can now be used in chat.",
      );
    } catch (error) {
      toast.error("Could not update provider", friendlyError(error));
    } finally {
      setActionKey(null);
    }
  };

  const testProvider = async (provider: ProviderSummary) => {
    const key = `${provider.id}:test`;
    if (actionKey) return;
    setActionKey(key);
    try {
      const { result } = await apiRequest<{ result: ProviderTestResult }>(
        `/providers/${provider.id}/test`,
        { method: "POST" },
      );
      await invalidate();
      if (result.ok) {
        toast.success("Connection verified", result.message);
      } else {
        toast.error("Connection test failed", result.message);
      }
    } catch (error) {
      toast.error("Connection test failed", friendlyError(error));
    } finally {
      setActionKey(null);
    }
  };

  const refreshModels = async (provider: ProviderSummary) => {
    const key = `${provider.id}:models`;
    if (actionKey) return;
    setActionKey(key);
    try {
      const result = await apiRequest<{
        models: ProviderModel[];
        warning?: string;
        fromCache: boolean;
      }>(`/providers/${provider.id}/models?refresh=1`);
      await invalidate();
      if (result.warning) {
        toast.error(
          "Catalog refresh used cached models",
          result.warning,
        );
      } else {
        toast.success(
          "Model catalog refreshed",
          `${result.models.length.toLocaleString()} model${result.models.length === 1 ? "" : "s"} available from ${provider.name}.`,
        );
      }
    } catch (error) {
      toast.error("Could not refresh models", friendlyError(error));
    } finally {
      setActionKey(null);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    const key = `${deleteTarget.id}:delete`;
    setActionKey(key);
    try {
      await apiRequest(`/providers/${deleteTarget.id}`, { method: "DELETE" });
      await invalidate();
      toast.success("Provider deleted", "Conversations remain, but new requests need another provider.");
      setDeleteTarget(null);
    } catch (error) {
      toast.error("Could not delete provider", friendlyError(error));
    } finally {
      setActionKey(null);
    }
  };

  return (
    <SettingsStack>
      <SettingsSection
        title="AI providers"
        description="Each provider is configured and tested independently. Keys never leave the server after storage."
        icon={<Zap size={15} />}
        action={
          <button type="button" className="btn-primary" onClick={openCreate}>
            <Plus size={14} />
            Add provider
          </button>
        }
        bodyClassName="px-4 py-4 sm:px-5"
      >
        {providersQuery.isLoading ? (
          <div className="flex items-center justify-center gap-2 py-12 text-[12px] text-mist-400">
            <Spinner size={14} className="text-azure-400" />
            Loading providers…
          </div>
        ) : providersQuery.isError ? (
          <div className="rounded-lg border border-red-400/15 bg-red-500/[0.05] px-4 py-4">
            <p className="text-[12px] font-medium text-red-300">
              Provider configurations are unavailable
            </p>
            <p className="mt-1 text-[11px] leading-relaxed text-mist-500">
              {friendlyError(providersQuery.error)}
            </p>
            <button
              type="button"
              className="btn-secondary mt-3"
              onClick={() => void providersQuery.refetch()}
            >
              Try again
            </button>
          </div>
        ) : sorted.length === 0 ? (
          <div className="rounded-xl border border-dashed border-white/[0.1] px-5 py-12 text-center">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.03] text-mist-400">
              <KeyRound size={18} />
            </div>
            <p className="mt-4 font-display text-[15px] font-semibold text-mist-100">
              No providers configured
            </p>
            <p className="mx-auto mt-1.5 max-w-[420px] text-[11.5px] leading-relaxed text-mist-500">
              Add OpenRouter, OpenAI, Anthropic, Gemini, or any OpenAI-compatible
              endpoint. AKTO tests the credential before you save, then discovers its
              model catalog.
            </p>
            <button type="button" className="btn-primary mt-5" onClick={openCreate}>
              <Plus size={14} />
              Add your first provider
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {sorted.map((provider) => {
              const status = testStatusMeta(provider.lastTestStatus);
              const busy = actionKey?.startsWith(`${provider.id}:`) ?? false;
              return (
                <article
                  key={provider.id}
                  className={clsx(
                    "overflow-hidden rounded-xl border bg-ink-900/40 transition-colors",
                    provider.enabled
                      ? "border-white/[0.085]"
                      : "border-white/[0.05] opacity-[0.78]",
                  )}
                >
                  <div className="flex items-start gap-3 px-4 pb-3.5 pt-4">
                    <span
                      className={clsx(
                        "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border text-[9.5px] font-bold tracking-wide",
                        providerAccent(provider.type),
                      )}
                    >
                      {providerMonogram(provider.type)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <h3 className="truncate text-[13px] font-semibold text-mist-100">
                          {provider.name}
                        </h3>
                        <Pill tone="muted">{PROVIDER_LABELS[provider.type]}</Pill>
                        {provider.supportsReasoning ? (
                          <Pill tone="info">Reasoning override</Pill>
                        ) : null}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-mist-500">
                        <span className="inline-flex items-center gap-1">
                          <KeyRound size={10} />
                          <span className="font-mono">{provider.keyHint ?? "Key saved"}</span>
                        </span>
                        {provider.baseUrl ? (
                          <span className="max-w-[300px] truncate font-mono text-[9.5px] text-mist-600">
                            {provider.baseUrl}
                          </span>
                        ) : null}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2 pt-0.5">
                      <span className="hidden text-[9.5px] font-medium uppercase tracking-[0.08em] text-mist-600 sm:block">
                        {provider.enabled ? "Enabled" : "Disabled"}
                      </span>
                      <Toggle
                        checked={provider.enabled}
                        onChange={() => void toggleProvider(provider)}
                        disabled={busy}
                        label={`${provider.enabled ? "Disable" : "Enable"} ${provider.name}`}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-px border-y border-white/[0.055] bg-white/[0.035] sm:grid-cols-4">
                    <div className="bg-ink-900/70 px-4 py-2.5">
                      <p className="text-[8.5px] font-semibold uppercase tracking-[0.11em] text-mist-600">
                        Models
                      </p>
                      <p className="mt-1 text-[11.5px] font-medium text-mist-200">
                        {provider.modelCount === null
                          ? "Not fetched"
                          : `${provider.modelCount.toLocaleString()} available`}
                      </p>
                    </div>
                    <div className="bg-ink-900/70 px-4 py-2.5">
                      <p className="text-[8.5px] font-semibold uppercase tracking-[0.11em] text-mist-600">
                        Default model
                      </p>
                      <p
                        className="mt-1 truncate font-mono text-[10.5px] text-mist-300"
                        title={provider.defaultModel ?? undefined}
                      >
                        {provider.defaultModel ?? "Auto-select first"}
                      </p>
                    </div>
                    <div className="bg-ink-900/70 px-4 py-2.5">
                      <p className="text-[8.5px] font-semibold uppercase tracking-[0.11em] text-mist-600">
                        Last test
                      </p>
                      <div className="mt-1 flex items-center gap-1.5">
                        {status ? (
                          <Pill tone={status.tone}>{status.label}</Pill>
                        ) : (
                          <span className="text-[10.5px] text-mist-500">Not tested</span>
                        )}
                      </div>
                    </div>
                    <div className="bg-ink-900/70 px-4 py-2.5">
                      <p className="text-[8.5px] font-semibold uppercase tracking-[0.11em] text-mist-600">
                        Catalog age
                      </p>
                      <p className="mt-1 text-[11px] text-mist-400">
                        {provider.modelsCachedAt
                          ? relativeTime(provider.modelsCachedAt)
                          : "Never refreshed"}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 px-3 py-2.5">
                    <button
                      type="button"
                      className="btn-ghost h-8 px-2.5 text-[11px]"
                      onClick={() => void testProvider(provider)}
                      disabled={busy}
                    >
                      {actionKey === `${provider.id}:test` ? (
                        <Spinner size={12} />
                      ) : (
                        <CheckCircle2 size={12} />
                      )}
                      Test
                    </button>
                    <button
                      type="button"
                      className="btn-ghost h-8 px-2.5 text-[11px]"
                      onClick={() => void refreshModels(provider)}
                      disabled={busy || !provider.enabled}
                    >
                      {actionKey === `${provider.id}:models` ? (
                        <Spinner size={12} />
                      ) : (
                        <RefreshCw size={12} />
                      )}
                      Refresh models
                    </button>
                    <button
                      type="button"
                      className="btn-ghost h-8 px-2.5 text-[11px]"
                      onClick={() => setManualTarget(provider)}
                      disabled={busy}
                    >
                      <Wrench size={12} />
                      Manual IDs
                    </button>
                    <button
                      type="button"
                      className="btn-ghost h-8 px-2.5 text-[11px]"
                      onClick={() => openEdit(provider)}
                      disabled={busy}
                    >
                      <Pencil size={12} />
                      Edit
                    </button>
                    <button
                      type="button"
                      className="btn-ghost ml-auto h-8 px-2.5 text-[11px] text-mist-500 hover:text-red-300"
                      onClick={() => setDeleteTarget(provider)}
                      disabled={busy}
                    >
                      {actionKey === `${provider.id}:delete` ? (
                        <Spinner size={12} />
                      ) : (
                        <Trash2 size={12} />
                      )}
                      Delete
                    </button>
                  </div>

                  {provider.manualModels.length > 0 ? (
                    <div className="border-t border-white/[0.055] px-4 py-2.5">
                      <p className="text-[8.5px] font-semibold uppercase tracking-[0.11em] text-mist-600">
                        Manual model IDs
                      </p>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {provider.manualModels.slice(0, 8).map((model) => (
                          <span
                            key={model}
                            className="max-w-full truncate rounded border border-white/[0.07] bg-white/[0.025] px-1.5 py-0.5 font-mono text-[9.5px] text-mist-400"
                            title={model}
                          >
                            {model}
                          </span>
                        ))}
                        {provider.manualModels.length > 8 ? (
                          <span className="text-[9.5px] text-mist-600">
                            +{provider.manualModels.length - 8} more
                          </span>
                        ) : null}
                      </div>
                    </div>
                  ) : null}
                </article>
              );
            })}
          </div>
        )}

        {sorted.length > 0 ? (
          <button
            type="button"
            className="btn-ghost mt-3 h-8 w-full border border-dashed border-white/[0.09] text-[11px] text-mist-400"
            onClick={onGoToModels}
          >
            Review the combined model catalog
          </button>
        ) : null}
      </SettingsSection>

      <SettingsNotice tone="info" icon={<ShieldCheck size={15} />} title="How credentials are protected">
        API keys are encrypted in the AKTO server with AES-256-GCM using a
        deployment-only key. They are never included in browser payloads, logs, or
        exported diagnostics. Provider rows are excluded from client-side Supabase
        access by RLS and revoked grants.
      </SettingsNotice>

      <ProviderFormModal
        key={editing?.id ?? "new-provider"}
        open={formOpen}
        provider={editing}
        onClose={() => {
          setFormOpen(false);
          setEditing(null);
        }}
        onSaved={handleSaved}
      />

      {manualTarget ? (
        <ManualModelsModal
          key={manualTarget.id}
          open
          provider={manualTarget}
          onClose={() => setManualTarget(null)}
          onSaved={handleSaved}
        />
      ) : null}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete provider?"
        description={`"${deleteTarget?.name ?? ""}" and its encrypted credential will be permanently removed. Existing conversations are kept, but you will need another provider to continue them.`}
        confirmLabel="Delete provider"
        destructive
        busy={Boolean(actionKey?.endsWith(":delete"))}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void confirmDelete()}
      />
    </SettingsStack>
  );
}
