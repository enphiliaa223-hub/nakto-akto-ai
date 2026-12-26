import type {
  ProviderModel,
  ProviderSummary,
  ReasoningPreset,
} from "../../shared/types";

const PROVIDER_ACCENTS: Record<string, string> = {
  openrouter: "border-violet-400/20 bg-violet-400/10 text-violet-300",
  openai: "border-emerald-400/20 bg-emerald-400/10 text-emerald-300",
  anthropic: "border-orange-400/20 bg-orange-400/10 text-orange-300",
  google: "border-sky-400/20 bg-sky-400/10 text-sky-300",
  "openai-compatible": "border-azure-400/20 bg-azure-400/10 text-azure-300",
};

const PROVIDER_MONOGRAMS: Record<string, string> = {
  openrouter: "OR",
  openai: "OA",
  anthropic: "AN",
  google: "G",
  "openai-compatible": "API",
};

export function providerAccent(type: string): string {
  return PROVIDER_ACCENTS[type] ?? PROVIDER_ACCENTS["openai-compatible"];
}

export function providerMonogram(type: string): string {
  return PROVIDER_MONOGRAMS[type] ?? "API";
}

export function formatContext(length: number | undefined): string | null {
  if (!length) return null;
  if (length >= 1_000_000) {
    const value = length / 1_000_000;
    return `${Number.isInteger(value) ? value : value.toFixed(1)}M context`;
  }
  if (length >= 1000) return `${Math.round(length / 1000)}K context`;
  return `${length} context`;
}

export function formatPrice(
  value: string | undefined,
  label: "in" | "out",
): string | null {
  if (value === undefined) return null;
  const number = Number(value);
  if (!Number.isFinite(number)) return null;
  if (number === 0) return "Free";
  if (number < 0.01) return `$${number.toFixed(4)} / 1M ${label}`;
  return `$${number.toFixed(2)} / 1M ${label}`;
}

export function chooseInitialSelection(
  providers: ProviderSummary[],
  models: ProviderModel[],
  preferenceProviderId: string | null | undefined,
  preferenceModelId: string | null | undefined,
): { providerId: string | null; modelId: string | null } {
  const enabled = providers.filter((provider) => provider.enabled);
  const preferredProvider =
    enabled.find((provider) => provider.id === preferenceProviderId) ?? enabled[0];
  if (!preferredProvider) return { providerId: null, modelId: null };

  const modelsForProvider = models.filter(
    (model) => model.providerId === preferredProvider.id,
  );
  const preferredModel =
    preferenceModelId &&
    (modelsForProvider.some((model) => model.id === preferenceModelId) ||
      preferredProvider.defaultModel === preferenceModelId ||
      preferredProvider.manualModels.includes(preferenceModelId))
      ? preferenceModelId
      : null;

  return {
    providerId: preferredProvider.id,
    modelId:
      preferredModel ??
      preferredProvider.defaultModel ??
      modelsForProvider[0]?.id ??
      null,
  };
}

export function findModel(
  models: ProviderModel[],
  providerId: string | null,
  modelId: string | null,
): ProviderModel | null {
  if (!providerId || !modelId) return null;
  return (
    models.find(
      (model) => model.providerId === providerId && model.id === modelId,
    ) ?? null
  );
}

export function reasoningLabel(preset: ReasoningPreset): string {
  return preset.toUpperCase();
}

export function reasoningDescription(preset: ReasoningPreset): string {
  if (preset === "low") return "Faster, economical reasoning for simpler requests.";
  if (preset === "high") return "Balanced effort for most substantial work.";
  return "Requests the provider's highest supported reasoning level.";
}

export function relativeTime(value: string): string {
  const date = new Date(value);
  const diff = Date.now() - date.getTime();
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days}d ago`;
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
  }).format(date);
}

export function groupLabel(value: string): string {
  const date = new Date(value);
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const days = Math.round((startToday.getTime() - start.getTime()) / 86_400_000);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days <= 7) return "Previous 7 days";
  if (days <= 30) return "Previous 30 days";
  return "Older";
}
