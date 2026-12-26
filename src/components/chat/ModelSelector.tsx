import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertCircle,
  BrainCircuit,
  Check,
  ChevronDown,
  Eye,
  Plus,
  RefreshCw,
  Search,
  Wrench,
} from "lucide-react";
import { clsx } from "clsx";
import type { ProviderModel, ProviderSummary } from "../../../shared/types";
import {
  findModel,
  formatContext,
  formatPrice,
  providerAccent,
  providerMonogram,
} from "../../lib/models";
import { Spinner } from "../ui/Loading";

export function ModelSelector({
  providers,
  models,
  selectedProviderId,
  selectedModelId,
  loading,
  errors,
  disabled,
  onSelect,
  onRefresh,
  refreshing,
}: {
  providers: ProviderSummary[];
  models: ProviderModel[];
  selectedProviderId: string | null;
  selectedModelId: string | null;
  loading: boolean;
  errors: Record<string, string>;
  disabled?: boolean;
  onSelect: (providerId: string, modelId: string) => void;
  onRefresh: () => void;
  refreshing: boolean;
}) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const selected = findModel(models, selectedProviderId, selectedModelId);
  const selectedProvider = providers.find(
    (provider) => provider.id === selectedProviderId,
  );

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => searchRef.current?.focus(), 40);
    const onPointerDown = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const grouped = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const filtered = needle
      ? models.filter(
          (model) =>
            model.name.toLowerCase().includes(needle) ||
            model.id.toLowerCase().includes(needle) ||
            model.providerName.toLowerCase().includes(needle),
        )
      : models;
    const map = new Map<string, ProviderModel[]>();
    for (const model of filtered) {
      const list = map.get(model.providerId) ?? [];
      list.push(model);
      map.set(model.providerId, list);
    }
    return providers
      .filter((provider) => provider.enabled && map.has(provider.id))
      .map((provider) => ({ provider, models: map.get(provider.id)! }));
  }, [models, providers, query]);

  const errorsList = providers
    .filter((provider) => provider.enabled && errors[provider.id])
    .map((provider) => ({ provider, message: errors[provider.id] }));

  const buttonLabel = selected?.name ?? selectedModelId ?? "Select model";
  const providerLabel = selectedProvider?.name ?? "No provider";

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        className={clsx(
          "group flex max-w-[240px] items-center gap-2.5 rounded-lg border border-white/[0.08] bg-white/[0.03] py-1.5 pl-2 pr-2 transition-colors hover:border-white/[0.14] hover:bg-white/[0.05]",
          disabled && "pointer-events-none opacity-50",
        )}
        onClick={() => setOpen((current) => !current)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Model: ${buttonLabel}, provider ${providerLabel}`}
        disabled={disabled}
      >
        <span
          className={clsx(
            "flex h-6 w-6 shrink-0 items-center justify-center rounded border text-[8px] font-bold tracking-wide",
            selectedProvider
              ? providerAccent(selectedProvider.type)
              : "border-white/10 bg-white/5 text-mist-500",
          )}
        >
          {selectedProvider ? providerMonogram(selectedProvider.type) : "—"}
        </span>
        <span className="min-w-0 text-left">
          <span className="block max-w-[150px] truncate text-[11.5px] font-semibold leading-tight text-mist-100">
            {buttonLabel}
          </span>
          <span className="mt-0.5 block max-w-[150px] truncate text-[9.5px] font-medium uppercase tracking-[0.07em] text-mist-500">
            {providerLabel}
          </span>
        </span>
        <ChevronDown
          size={13}
          className="ml-0.5 shrink-0 text-mist-500 transition-transform group-aria-expanded:rotate-180"
        />
      </button>

      {open ? (
        <div
          className="absolute right-0 top-[calc(100%+8px)] z-50 w-[min(420px,calc(100vw-24px))] animate-scale-in overflow-hidden rounded-xl border border-white/[0.11] bg-ink-800 shadow-panel"
          role="listbox"
          aria-label="Available models"
        >
          <div className="border-b border-white/[0.07] px-3 pb-2.5 pt-3">
            <div className="mb-2 flex items-center justify-between">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.11em] text-mist-300">
                  Model
                </p>
                <p className="mt-0.5 text-[10.5px] text-mist-500">
                  Only configured, enabled providers
                </p>
              </div>
              <button
                type="button"
                className="icon-button h-7 w-7"
                onClick={onRefresh}
                disabled={refreshing}
                title="Refresh model catalogs"
                aria-label="Refresh model catalogs"
              >
                {refreshing ? (
                  <Spinner size={13} />
                ) : (
                  <RefreshCw size={13} />
                )}
              </button>
            </div>
            <div className="relative">
              <Search
                size={13}
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-mist-500"
              />
              <input
                ref={searchRef}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search models…"
                className="h-8 w-full rounded-md border border-white/[0.08] bg-ink-950/60 pl-8 pr-2.5 text-[12px] text-mist-100 outline-none placeholder:text-mist-500 focus:border-azure-500/50"
                aria-label="Search models"
              />
            </div>
          </div>

          <div className="max-h-[min(58vh,440px)] overflow-y-auto p-1.5">
            {loading ? (
              <div className="flex items-center justify-center gap-2 py-10 text-[12px] text-mist-400">
                <Spinner size={14} className="text-azure-400" />
                Loading model catalogs…
              </div>
            ) : grouped.length === 0 && errorsList.length === 0 ? (
              <div className="px-4 py-8 text-center">
                <Wrench size={18} className="mx-auto text-mist-500" />
                <p className="mt-2.5 text-[12.5px] font-medium text-mist-200">
                  {query ? "No matching models" : "No models available"}
                </p>
                <p className="mt-1 text-[11.5px] leading-relaxed text-mist-500">
                  {query
                    ? "Try a broader search."
                    : "Add a provider or refresh its model catalog."}
                </p>
              </div>
            ) : (
              <>
                {grouped.map(({ provider, models: providerModels }) => (
                  <div key={provider.id} className="mb-1 last:mb-0">
                    <div className="flex items-center gap-2 px-2 pb-1 pt-2">
                      <span
                        className={clsx(
                          "flex h-[18px] min-w-[18px] items-center justify-center rounded border px-1 text-[7px] font-bold",
                          providerAccent(provider.type),
                        )}
                      >
                        {providerMonogram(provider.type)}
                      </span>
                      <span className="text-[10px] font-semibold uppercase tracking-[0.09em] text-mist-500">
                        {provider.name}
                      </span>
                      <span className="text-[9.5px] text-mist-600">
                        {providerModels.length}
                      </span>
                    </div>
                    {providerModels.map((model) => {
                      const isSelected =
                        model.providerId === selectedProviderId &&
                        model.id === selectedModelId;
                      const context = formatContext(model.contextLength);
                      const inputPrice = formatPrice(model.pricing?.prompt, "in");
                      return (
                        <button
                          key={`${model.providerId}:${model.id}`}
                          type="button"
                          role="option"
                          aria-selected={isSelected}
                          onClick={() => {
                            onSelect(model.providerId, model.id);
                            setOpen(false);
                          }}
                          className={clsx(
                            "group flex w-full items-start gap-2.5 rounded-lg px-2 py-2 text-left transition-colors",
                            isSelected
                              ? "bg-azure-500/[0.1]"
                              : "hover:bg-white/[0.045]",
                          )}
                        >
                          <span
                            className={clsx(
                              "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border",
                              isSelected
                                ? "border-azure-400 bg-azure-500 text-white"
                                : "border-white/[0.13] text-transparent group-hover:border-white/[0.22]",
                            )}
                          >
                            <Check size={10} strokeWidth={3} />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center gap-1.5">
                              <span className="truncate text-[12px] font-medium text-mist-100">
                                {model.name}
                              </span>
                              {model.capabilities.reasoning ? (
                                <BrainCircuit
                                  size={11}
                                  className="shrink-0 text-azure-400/80"
                                  aria-label="Supports reasoning controls"
                                />
                              ) : null}
                              {model.capabilities.vision ? (
                                <Eye
                                  size={11}
                                  className="shrink-0 text-mist-500"
                                  aria-label="Supports image input"
                                />
                              ) : null}
                            </span>
                            <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[9.5px] text-mist-500">
                              <span className="max-w-[230px] truncate font-mono text-[9px]">
                                {model.id}
                              </span>
                              {context ? <span>{context}</span> : null}
                              {inputPrice ? <span>{inputPrice}</span> : null}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ))}
                {errorsList.map(({ provider, message }) => (
                  <div
                    key={provider.id}
                    className="mx-1.5 mt-1 flex gap-2 rounded-lg border border-amber-400/10 bg-amber-400/[0.035] px-2.5 py-2"
                  >
                    <AlertCircle
                      size={13}
                      className="mt-0.5 shrink-0 text-amber-400"
                    />
                    <div className="min-w-0">
                      <p className="text-[10.5px] font-medium text-amber-200">
                        {provider.name} catalog unavailable
                      </p>
                      <p className="mt-0.5 line-clamp-2 text-[10px] leading-relaxed text-mist-500">
                        {message}
                      </p>
                    </div>
                  </div>
                ))}
              </>
            )}
          </div>

          <button
            type="button"
            className="flex w-full items-center justify-between border-t border-white/[0.07] px-3 py-2.5 text-[11px] font-medium text-mist-400 transition-colors hover:bg-white/[0.03] hover:text-mist-200"
            onClick={() => {
              setOpen(false);
              navigate("/settings?tab=providers");
            }}
          >
            <span className="flex items-center gap-1.5">
              <Plus size={12} />
              Manage providers
            </span>
            <span className="text-[9.5px] uppercase tracking-wider text-mist-600">
              Settings
            </span>
          </button>
        </div>
      ) : null}
    </div>
  );
}
