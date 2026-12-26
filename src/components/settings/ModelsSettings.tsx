import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  BrainCircuit,
  Eye,
  Plus,
  RefreshCw,
  Search,
  Wrench,
} from "lucide-react";
import { clsx } from "clsx";
import type {
  ModelCapabilities,
  ProviderModel,
  ProviderSummary,
} from "../../../shared/types";
import { useModelCatalog, useProviders } from "../../hooks/queries";
import { apiRequest } from "../../lib/api";
import { friendlyError } from "../../lib/errors";
import {
  formatContext,
  formatPrice,
  providerAccent,
  providerMonogram,
} from "../../lib/models";
import { PROVIDER_LABELS } from "../../lib/config";
import { useToast } from "../../context/ToastContext";
import { Spinner } from "../ui/Loading";
import { ManualModelsModal } from "./ManualModelsModal";
import {
  Pill,
  SettingsNotice,
  SettingsSection,
  SettingsStack,
} from "./SettingsUI";

const MANUAL_CAPABILITIES: ModelCapabilities = {
  reasoning: false,
  reasoningMode: "none",
  reasoningNote:
    "Manual model. The server resolves capabilities from provider metadata at request time.",
  vision: false,
  tools: false,
  streaming: true,
};

function manualModelFor(provider: ProviderSummary, id: string): ProviderModel {
  return {
    id,
    name: id,
    providerId: provider.id,
    providerName: provider.name,
    providerType: provider.type,
    capabilities: MANUAL_CAPABILITIES,
    source: "manual",
  };
}

function ModelRow({
  model,
  isDefault,
}: {
  model: ProviderModel;
  isDefault: boolean;
}) {
  const context = formatContext(model.contextLength);
  const input = formatPrice(model.pricing?.prompt, "in");
  const output = formatPrice(model.pricing?.completion, "out");
  return (
    <div className="flex items-start gap-3 border-t border-white/[0.045] px-4 py-2.5 first:border-t-0">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="truncate text-[12px] font-medium text-mist-100">
            {model.name}
          </span>
          {isDefault ? <Pill tone="info">Default</Pill> : null}
          {model.source === "manual" ? <Pill tone="muted">Manual</Pill> : null}
          {model.capabilities.reasoning ? (
            <span className="inline-flex items-center gap-1 text-[9.5px] text-azure-300/90">
              <BrainCircuit size={10} />
              reasoning
            </span>
          ) : null}
          {model.capabilities.vision ? (
            <span className="inline-flex items-center gap-1 text-[9.5px] text-mist-400">
              <Eye size={10} />
              vision
            </span>
          ) : null}
        </div>
        <p
          className="mt-0.5 truncate font-mono text-[9.5px] text-mist-500"
          title={model.id}
        >
          {model.id}
        </p>
      </div>
      <div className="hidden shrink-0 flex-col items-end gap-0.5 text-right sm:flex">
        {context ? (
          <span className="text-[9.5px] text-mist-400">{context}</span>
        ) : null}
        {input || output ? (
          <span className="text-[9px] text-mist-600">
            {input ?? "—"} in · {output ?? "—"} out
          </span>
        ) : null}
      </div>
    </div>
  );
}

export function ModelsSettings({ onGoToProviders }: { onGoToProviders: () => void }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const providersQuery = useProviders();
  const providers = useMemo(
    () => providersQuery.data ?? [],
    [providersQuery.data],
  );
  const catalog = useModelCatalog(providersQuery.data);
  const [query, setQuery] = useState("");
  const [refreshingAll, setRefreshingAll] = useState(false);
  const [refreshingId, setRefreshingId] = useState<string | null>(null);
  const [manualTarget, setManualTarget] = useState<ProviderSummary | null>(null);

  const grouped = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return providers.map((provider) => {
      const remote =
        catalog.data?.models.filter((model) => model.providerId === provider.id) ??
        [];
      const extras = provider.manualModels
        .filter((id) => !remote.some((model) => model.id === id))
        .map((id) => manualModelFor(provider, id));
      const all = [...remote, ...extras];
      const models = needle
        ? all.filter(
            (model) =>
              model.name.toLowerCase().includes(needle) ||
              model.id.toLowerCase().includes(needle) ||
              provider.name.toLowerCase().includes(needle),
          )
        : all;
      return {
        provider,
        models,
        error: catalog.data?.errors[provider.id] ?? null,
      };
    });
  }, [catalog.data, providers, query]);

  const allModelCount = grouped.reduce((sum, group) => sum + group.models.length, 0);
  const enabledCount = providers.filter((provider) => provider.enabled).length;

  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["models"] }),
      queryClient.invalidateQueries({ queryKey: ["providers"] }),
    ]);
  };

  const refreshAll = async () => {
    if (refreshingAll) return;
    const enabled = providers.filter((provider) => provider.enabled);
    if (enabled.length === 0) {
      toast.error("No enabled providers", "Enable a provider before refreshing catalogs.");
      return;
    }
    setRefreshingAll(true);
    const results = await Promise.allSettled(
      enabled.map((provider) =>
        apiRequest(`/providers/${provider.id}/models?refresh=1`),
      ),
    );
    await invalidate();
    setRefreshingAll(false);
    const failures = results.filter((result) => result.status === "rejected").length;
    if (failures === 0) {
      toast.success(
        "Model catalogs refreshed",
        `${enabled.length} provider${enabled.length === 1 ? "" : "s"} updated.`,
      );
    } else {
      toast.error(
        "Some catalogs could not refresh",
        `${failures} of ${enabled.length} provider${enabled.length === 1 ? "" : "s"} failed. Cached models remain available where present.`,
      );
    }
  };

  const refreshOne = async (provider: ProviderSummary) => {
    if (refreshingId) return;
    setRefreshingId(provider.id);
    try {
      const result = await apiRequest<{ models: ProviderModel[]; warning?: string }>(
        `/providers/${provider.id}/models?refresh=1`,
      );
      await invalidate();
      if (result.warning) {
        toast.error("Catalog refresh used cached models", result.warning);
      } else {
        toast.success(
          `${provider.name} refreshed`,
          `${result.models.length.toLocaleString()} model${result.models.length === 1 ? "" : "s"} available.`,
        );
      }
    } catch (error) {
      toast.error("Could not refresh models", friendlyError(error));
    } finally {
      setRefreshingId(null);
    }
  };

  const handleManualSaved = (provider: ProviderSummary) => {
    setManualTarget(provider);
    void invalidate();
  };

  return (
    <SettingsStack>
      <SettingsSection
        title="Model catalog"
        description="Models are discovered from each enabled provider and merged with any manual IDs you add."
        icon={<BrainCircuit size={15} />}
        action={
          <button
            type="button"
            className="btn-secondary"
            onClick={() => void refreshAll()}
            disabled={refreshingAll || enabledCount === 0}
          >
            {refreshingAll ? <Spinner size={13} /> : <RefreshCw size={13} />}
            Refresh all
          </button>
        }
      >
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative w-full sm:max-w-[320px]">
              <Search
                size={13}
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-mist-500"
              />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search models or providers…"
                className="field h-9 py-0 pl-8 text-[12px]"
                aria-label="Search model catalog"
              />
            </div>
            <p className="text-[10.5px] text-mist-500">
              {allModelCount.toLocaleString()} model{allModelCount === 1 ? "" : "s"} across{" "}
              {providers.length} provider{providers.length === 1 ? "" : "s"}
            </p>
          </div>

          {catalog.isLoading ? (
            <div className="flex items-center justify-center gap-2 rounded-lg border border-white/[0.06] py-10 text-[11.5px] text-mist-400">
              <Spinner size={14} className="text-azure-400" />
              Loading model catalogs…
            </div>
          ) : null}
        </div>
      </SettingsSection>

      {providers.length === 0 ? (
        <SettingsSection title="No providers" description="Add a provider to discover models.">
          <button type="button" className="btn-primary" onClick={onGoToProviders}>
            <Plus size={14} />
            Configure a provider
          </button>
        </SettingsSection>
      ) : (
        grouped.map(({ provider, models, error }) => {
          const busy = refreshingId === provider.id;
          return (
            <section
              key={provider.id}
              className={clsx(
                "overflow-hidden rounded-xl border bg-ink-850/70",
                provider.enabled ? "border-white/[0.075]" : "border-white/[0.05]",
              )}
            >
              <div className="flex items-start gap-3 px-4 py-3.5">
                <span
                  className={clsx(
                    "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border text-[8.5px] font-bold",
                    providerAccent(provider.type),
                  )}
                >
                  {providerMonogram(provider.type)}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <h3 className="text-[13px] font-semibold text-mist-100">
                      {provider.name}
                    </h3>
                    <Pill tone="muted">{PROVIDER_LABELS[provider.type]}</Pill>
                    {provider.enabled ? (
                      <Pill tone="success">Enabled</Pill>
                    ) : (
                      <Pill tone="warning">Disabled</Pill>
                    )}
                  </div>
                  <p className="mt-0.5 text-[10.5px] text-mist-500">
                    {models.length.toLocaleString()} model{models.length === 1 ? "" : "s"}
                    {provider.modelsCachedAt
                      ? ` · cached ${new Date(provider.modelsCachedAt).toLocaleDateString()}`
                      : " · not fetched yet"}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    className="icon-button h-8 w-8"
                    onClick={() => void refreshOne(provider)}
                    disabled={busy || !provider.enabled}
                    title="Refresh this catalog"
                    aria-label={`Refresh ${provider.name} models`}
                  >
                    {busy ? <Spinner size={13} /> : <RefreshCw size={13} />}
                  </button>
                  <button
                    type="button"
                    className="icon-button h-8 w-8"
                    onClick={() => setManualTarget(provider)}
                    title="Add manual model IDs"
                    aria-label={`Add manual model IDs for ${provider.name}`}
                  >
                    <Wrench size={13} />
                  </button>
                </div>
              </div>

              {!provider.enabled ? (
                <div className="mx-4 mb-3 rounded-lg border border-amber-400/12 bg-amber-400/[0.04] px-3 py-2 text-[10.5px] leading-relaxed text-amber-200/90">
                  This provider is disabled. Remote models are hidden; manual IDs are
                  shown below but cannot be used in chat until it is enabled.
                </div>
              ) : null}

              {error ? (
                <div className="mx-4 mb-3 flex gap-2 rounded-lg border border-amber-400/12 bg-amber-400/[0.04] px-3 py-2">
                  <AlertCircle size={13} className="mt-0.5 shrink-0 text-amber-400" />
                  <p className="text-[10.5px] leading-relaxed text-amber-200/90">
                    {error}
                  </p>
                </div>
              ) : null}

              {models.length === 0 ? (
                <div className="px-4 pb-5 pt-1 text-center">
                  <p className="text-[11.5px] text-mist-500">
                    {query.trim()
                      ? "No models match this search for this provider."
                      : provider.enabled
                        ? "No models found yet. Refresh the catalog or add a manual ID."
                        : "No manual model IDs recorded."}
                  </p>
                </div>
              ) : (
                <div className="border-t border-white/[0.055]">
                  {models.slice(0, query.trim() ? 100 : 40).map((model) => (
                    <ModelRow
                      key={model.id}
                      model={model}
                      isDefault={provider.defaultModel === model.id}
                    />
                  ))}
                  {models.length > (query.trim() ? 100 : 40) ? (
                    <div className="border-t border-white/[0.045] px-4 py-2.5 text-[10.5px] text-mist-500">
                      Showing the first {query.trim() ? 100 : 40} of {models.length}. Use
                      search to narrow the catalog.
                    </div>
                  ) : null}
                </div>
              )}
            </section>
          );
        })
      )}

      <SettingsNotice tone="neutral" icon={<Wrench size={15} />} title="Manual model IDs">
        Catalogs are provider-controlled and can lag behind launches. Add a manual ID
        when you know a model exists but it is missing here. AKTO validates access when
        you run a model test or send a message.
      </SettingsNotice>

      {manualTarget ? (
        <ManualModelsModal
          key={manualTarget.id}
          open
          provider={manualTarget}
          onClose={() => setManualTarget(null)}
          onSaved={handleManualSaved}
        />
      ) : null}
    </SettingsStack>
  );
}
