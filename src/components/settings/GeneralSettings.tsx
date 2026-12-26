import { useEffect, useMemo, useState } from "react";
import {
  BellOff,
  Check,
  Gauge,
  Monitor,
  Moon,
  Save,
  SlidersHorizontal,
  UserRound,
} from "lucide-react";
import { clsx } from "clsx";
import type { ReasoningPreset } from "../../../shared/types";
import {
  useModelCatalog,
  usePreferences,
  useProviders,
  useSavePreferences,
} from "../../hooks/queries";
import { useToast } from "../../context/ToastContext";
import { friendlyError } from "../../lib/errors";
import {
  chooseInitialSelection,
  findModel,
  formatContext,
  reasoningDescription,
} from "../../lib/models";
import { Spinner } from "../ui/Loading";
import {
  Pill,
  SettingsNotice,
  SettingsRow,
  SettingsSection,
  SettingsStack,
} from "./SettingsUI";

const PRESETS: ReasoningPreset[] = ["low", "high", "max"];
const THEMES = [
  {
    id: "dark" as const,
    label: "Deep dark",
    description: "Layered graphite surfaces with a cool blue accent.",
    icon: Moon,
  },
  {
    id: "oled" as const,
    label: "OLED black",
    description: "True-black panels for OLED displays and low-light work.",
    icon: Monitor,
  },
];

export function GeneralSettings() {
  const toast = useToast();
  const providersQuery = useProviders();
  const preferencesQuery = usePreferences();
  const catalog = useModelCatalog(providersQuery.data);
  const savePreferences = useSavePreferences();

  const providers = useMemo(
    () => (providersQuery.data ?? []).filter((provider) => provider.enabled),
    [providersQuery.data],
  );
  const models = useMemo(
    () => catalog.data?.models ?? [],
    [catalog.data],
  );

  const [initialized, setInitialized] = useState(false);
  const [displayName, setDisplayName] = useState("");
  const [providerId, setProviderId] = useState<string | null>(null);
  const [modelId, setModelId] = useState<string | null>(null);
  const [reasoning, setReasoning] = useState<ReasoningPreset>("high");
  const [theme, setTheme] = useState<"dark" | "oled">("dark");

  useEffect(() => {
    if (!preferencesQuery.data || initialized) return;
    const preferences = preferencesQuery.data;
    const selection = chooseInitialSelection(
      providers,
      models,
      preferences.defaultProviderId,
      preferences.defaultModelId,
    );
    setDisplayName(preferences.displayName);
    setReasoning(preferences.reasoningPreset);
    setTheme(preferences.theme);
    setProviderId(selection.providerId);
    setModelId(selection.modelId);
    setInitialized(true);
  }, [initialized, models, preferencesQuery.data, providers]);

  useEffect(() => {
    if (!initialized || modelId || !providerId) return;
    const provider = providers.find((item) => item.id === providerId);
    const fallback =
      provider?.defaultModel ??
      models.find((model) => model.providerId === providerId)?.id ??
      null;
    if (fallback) setModelId(fallback);
  }, [initialized, modelId, models, providerId, providers]);

  const selectedProvider = providers.find((provider) => provider.id === providerId);
  const selectedModel = findModel(models, providerId, modelId);
  const providerModels = models.filter((model) => model.providerId === providerId);

  const original = preferencesQuery.data;
  const dirty =
    Boolean(original) &&
    (displayName.trim() !== original!.displayName ||
      providerId !== original!.defaultProviderId ||
      modelId !== original!.defaultModelId ||
      reasoning !== original!.reasoningPreset ||
      theme !== original!.theme);

  const canSave =
    initialized && displayName.trim().length > 0 && dirty && !savePreferences.isPending;

  const chooseProvider = (nextProviderId: string) => {
    setProviderId(nextProviderId);
    const provider = providers.find((item) => item.id === nextProviderId);
    const first =
      provider?.defaultModel ??
      models.find((model) => model.providerId === nextProviderId)?.id ??
      null;
    setModelId(first);
  };

  const handleSave = async () => {
    try {
      await savePreferences.mutateAsync({
        displayName: displayName.trim(),
        defaultProviderId: providerId,
        defaultModelId: modelId,
        reasoningPreset: reasoning,
        theme,
      });
      toast.success("Preferences saved", "Defaults apply to new conversations.");
    } catch (error) {
      toast.error("Could not save preferences", friendlyError(error));
    }
  };

  const loading = providersQuery.isLoading || preferencesQuery.isLoading;

  return (
    <SettingsStack>
      <SettingsSection
        title="Profile & defaults"
        description="These values shape new conversations. Existing chats keep their own model."
        icon={<UserRound size={15} />}
        action={
          <button
            type="button"
            className="btn-primary"
            onClick={() => void handleSave()}
            disabled={!canSave}
          >
            {savePreferences.isPending ? <Spinner size={13} /> : <Save size={13} />}
            Save changes
          </button>
        }
      >
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-8 text-[11.5px] text-mist-400">
            <Spinner size={14} className="text-azure-400" />
            Loading preferences…
          </div>
        ) : preferencesQuery.isError ? (
          <div className="rounded-lg border border-red-400/15 bg-red-500/[0.05] px-3.5 py-3">
            <p className="text-[11.5px] font-medium text-red-300">
              Preferences could not be loaded
            </p>
            <p className="mt-0.5 text-[10.5px] text-mist-500">
              {friendlyError(preferencesQuery.error)}
            </p>
            <button
              type="button"
              className="btn-secondary mt-2.5"
              onClick={() => void preferencesQuery.refetch()}
            >
              Try again
            </button>
          </div>
        ) : (
          <div className="divide-y divide-white/[0.055]">
            <SettingsRow
              title="Display name"
              description="Shown in the sidebar and as your identity in the workspace."
            >
              <input
                className="field h-9 w-full py-0 text-[12.5px] sm:w-[260px]"
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
                maxLength={80}
                aria-label="Display name"
              />
            </SettingsRow>

            <SettingsRow
              title="Default provider"
              description={
                providers.length === 0
                  ? "Add and enable a provider first."
                  : "New chats start with this provider when available."
              }
            >
              <select
                className="field h-9 w-full py-0 text-[12px] sm:w-[260px]"
                value={providerId ?? ""}
                onChange={(event) => chooseProvider(event.target.value)}
                disabled={providers.length === 0}
                aria-label="Default provider"
              >
                {providers.length === 0 ? <option value="">No enabled providers</option> : null}
                {providers.map((provider) => (
                  <option key={provider.id} value={provider.id}>
                    {provider.name}
                  </option>
                ))}
              </select>
            </SettingsRow>

            <SettingsRow
              title="Default model"
              description={
                selectedProvider
                  ? selectedModel
                    ? [
                        selectedModel.id,
                        formatContext(selectedModel.contextLength),
                      ]
                        .filter(Boolean)
                        .join(" · ")
                    : "The selected provider has no fetched models yet."
                  : "Choose a provider to pick a default model."
              }
            >
              <select
                className="field h-9 w-full py-0 font-mono text-[11px] sm:w-[260px]"
                value={modelId ?? ""}
                onChange={(event) => setModelId(event.target.value || null)}
                disabled={providerModels.length === 0}
                aria-label="Default model"
              >
                {providerModels.length === 0 ? (
                  <option value="">No models available</option>
                ) : null}
                {providerModels.map((model) => (
                  <option key={model.id} value={model.id}>
                    {model.name}
                  </option>
                ))}
              </select>
            </SettingsRow>
          </div>
        )}
      </SettingsSection>

      <SettingsSection
        title="Reasoning default"
        description="AKTO maps these presets onto documented provider parameters only. Unsupported models are left untouched."
        icon={<Gauge size={15} />}
      >
        <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Default reasoning preset">
          {PRESETS.map((preset) => {
            const selected = preset === reasoning;
            return (
              <button
                key={preset}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => setReasoning(preset)}
                className={clsx(
                  "rounded-xl border px-3.5 py-3 text-left transition-colors",
                  selected
                    ? "border-azure-500/40 bg-azure-500/[0.08]"
                    : "border-white/[0.075] bg-white/[0.02] hover:border-white/[0.13] hover:bg-white/[0.04]",
                )}
              >
                <div className="flex items-center justify-between">
                  <span
                    className={clsx(
                      "text-[11px] font-bold tracking-[0.08em]",
                      selected ? "text-azure-200" : "text-mist-200",
                    )}
                  >
                    {preset.toUpperCase()}
                  </span>
                  {selected ? <Check size={13} className="text-azure-400" /> : null}
                </div>
                <p className="mt-1.5 text-[10.5px] leading-relaxed text-mist-500">
                  {reasoningDescription(preset)}
                </p>
              </button>
            );
          })}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Pill tone={selectedModel?.capabilities.reasoning ? "success" : "muted"}>
            {selectedModel?.capabilities.reasoning ? "Reasoning supported" : "No verified reasoning"}
          </Pill>
          <p className="text-[10.5px] leading-relaxed text-mist-500">
            {selectedModel
              ? selectedModel.capabilities.reasoningNote ??
                "The selected model advertises reasoning support."
              : "Select a model above to see its capability details."}
          </p>
        </div>
      </SettingsSection>

      <SettingsSection
        title="Appearance"
        description="Theme applies across chat and settings on this account."
        icon={<SlidersHorizontal size={15} />}
      >
        <div className="grid gap-2.5 sm:grid-cols-2">
          {THEMES.map((option) => {
            const selected = option.id === theme;
            const Icon = option.icon;
            return (
              <button
                key={option.id}
                type="button"
                onClick={() => setTheme(option.id)}
                aria-pressed={selected}
                className={clsx(
                  "flex items-start gap-3 rounded-xl border p-3 text-left transition-colors",
                  selected
                    ? "border-azure-500/40 bg-azure-500/[0.07]"
                    : "border-white/[0.075] bg-white/[0.02] hover:border-white/[0.13] hover:bg-white/[0.04]",
                )}
              >
                <span
                  className={clsx(
                    "mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border",
                    option.id === "oled"
                      ? "border-white/[0.12] bg-black text-mist-300"
                      : "border-white/[0.09] bg-ink-800 text-azure-300",
                  )}
                >
                  <Icon size={15} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span className="text-[12px] font-semibold text-mist-100">
                      {option.label}
                    </span>
                    {selected ? (
                      <Check size={12} className="text-azure-400" />
                    ) : null}
                  </span>
                  <span className="mt-0.5 block text-[10.5px] leading-relaxed text-mist-500">
                    {option.description}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
        {dirty ? (
          <p className="mt-3 text-[10.5px] text-amber-300/80">
            Unsaved changes. Use “Save changes” above to keep these defaults.
          </p>
        ) : null}
      </SettingsSection>

      <SettingsNotice tone="neutral" icon={<BellOff size={15} />} title="No telemetry">
        AKTO AI does not include analytics, ad, or telemetry scripts. Conversation
        content is stored only in your Supabase project and sent only to the provider
        you choose for each request.
      </SettingsNotice>
    </SettingsStack>
  );
}
