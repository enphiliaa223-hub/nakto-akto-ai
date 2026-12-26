import {
  ArrowUpRight,
  Code2,
  Compass,
  Layers3,
  PenTool,
  Plus,
  Sparkles,
} from "lucide-react";
import type { ProviderModel, ProviderSummary } from "../../../shared/types";
import { providerMonogram, providerAccent } from "../../lib/models";
import { clsx } from "clsx";

const SUGGESTIONS = [
  {
    icon: Code2,
    label: "Build",
    title: "Write production-ready code",
    prompt:
      "Write a production-ready implementation for the following, including error handling and tests:",
  },
  {
    icon: Layers3,
    label: "Think",
    title: "Design a system architecture",
    prompt:
      "Design a system architecture for the following product. Cover data flow, failure modes, and trade-offs:",
  },
  {
    icon: PenTool,
    label: "Refine",
    title: "Sharpen a piece of writing",
    prompt:
      "Edit the following draft to be clearer, more direct, and more compelling while preserving its voice:",
  },
  {
    icon: Compass,
    label: "Explore",
    title: "Teach me something difficult",
    prompt:
      "Explain the following concept from first principles, with a concrete example and common misconceptions:",
  },
];

export function EmptyState({
  displayName,
  providers,
  selectedProvider,
  selectedModel,
  onUsePrompt,
  onOpenTemplates,
  onOpenSettings,
}: {
  displayName: string;
  providers: ProviderSummary[];
  selectedProvider: ProviderSummary | null;
  selectedModel: ProviderModel | null;
  onUsePrompt: (prompt: string) => void;
  onOpenTemplates: () => void;
  onOpenSettings: () => void;
}) {
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const firstName = displayName.trim().split(/\s+/)[0] || "Owner";
  const enabledProviders = providers.filter((provider) => provider.enabled);

  return (
    <div className="mx-auto flex w-full max-w-[780px] flex-col justify-center px-5 pb-6 pt-8 sm:px-8 sm:pt-14 lg:min-h-[calc(100dvh-190px)]">
      <div className="animate-fade-up">
        <div className="mb-5 flex items-center gap-2 text-[9.5px] font-semibold uppercase tracking-[0.17em] text-mist-500">
          <span className="h-px w-5 bg-azure-500/50" />
          AKTO / private workspace
        </div>
        <h1 className="font-display text-[clamp(2rem,4.8vw,3.35rem)] font-semibold leading-[1.06] tracking-[-0.05em] text-mist-50">
          {greeting}, {firstName}.
        </h1>
        <p className="mt-3 max-w-[520px] text-[14px] leading-relaxed text-mist-400">
          {enabledProviders.length === 0
            ? "Connect your first AI provider to begin. Your credentials stay encrypted on the server."
            : "What are we working on? Your conversations and model choices stay in sync across every device."}
        </p>
      </div>

      {providers.length === 0 ? (
        <div className="mt-9 animate-fade-up rounded-xl border border-white/[0.09] bg-ink-850 p-5 shadow-lift sm:p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex gap-3.5">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-azure-400/15 bg-azure-500/[0.07] text-azure-300">
                <Plus size={18} />
              </div>
              <div>
                <h2 className="text-[13.5px] font-semibold text-mist-100">
                  Add your first provider
                </h2>
                <p className="mt-1 max-w-[430px] text-[12px] leading-relaxed text-mist-500">
                  OpenRouter, OpenAI, Anthropic, Gemini, or any OpenAI-compatible API.
                  API keys are encrypted with AES-256-GCM and never returned to this
                  browser.
                </p>
              </div>
            </div>
            <button
              type="button"
              className="btn-primary shrink-0"
              onClick={onOpenSettings}
            >
              Configure provider
              <ArrowUpRight size={14} />
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="mt-9 flex items-end justify-between gap-3">
            <div>
              <p className="text-[9px] font-semibold uppercase tracking-[0.14em] text-mist-500">
                Starter prompts
              </p>
              <p className="mt-1 text-[10.5px] text-mist-600">
                Lokal · tidak memakai token sampai dikirim
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenTemplates}
              className="shrink-0 text-[10.5px] font-medium text-azure-300/85 transition-colors hover:text-azure-200"
            >
              Semua template →
            </button>
          </div>
          <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
            {SUGGESTIONS.map((suggestion, index) => (
              <button
                key={suggestion.title}
                type="button"
                onClick={() => onUsePrompt(suggestion.prompt)}
                className="group flex animate-fade-up items-start gap-3.5 rounded-xl border border-white/[0.075] bg-white/[0.018] p-3.5 text-left transition-all duration-150 hover:border-white/[0.13] hover:bg-white/[0.038]"
                style={{ animationDelay: `${60 + index * 40}ms` }}
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/[0.07] bg-white/[0.03] text-mist-400 transition-colors group-hover:border-azure-400/20 group-hover:text-azure-300">
                  <suggestion.icon size={15} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-3">
                    <span className="text-[9px] font-semibold uppercase tracking-[0.13em] text-mist-500">
                      {suggestion.label}
                    </span>
                    <ArrowUpRight
                      size={13}
                      className="shrink-0 text-mist-600 transition-all group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-mist-300"
                    />
                  </span>
                  <span className="mt-1.5 block text-[12.5px] font-medium leading-snug text-mist-200">
                    {suggestion.title}
                  </span>
                </span>
              </button>
            ))}
          </div>
        </>
      )}

      <div className="mt-7 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-white/[0.06] pt-4 text-[10px] text-mist-500">
        {selectedProvider && selectedModel ? (
          <>
            <span className="flex items-center gap-2">
              <span
                className={clsx(
                  "flex h-5 min-w-5 items-center justify-center rounded border px-1 text-[7px] font-bold",
                  providerAccent(selectedProvider.type),
                )}
              >
                {providerMonogram(selectedProvider.type)}
              </span>
              Ready with{" "}
              <span className="font-medium text-mist-300">{selectedModel.name}</span>
              {selectedModel.capabilities.reasoning ? (
                <span className="flex items-center gap-1 text-azure-300/80">
                  <Sparkles size={10} />
                  reasoning
                </span>
              ) : null}
            </span>
            <span className="hidden h-3 w-px bg-white/10 sm:block" />
          </>
        ) : enabledProviders.length > 0 ? (
          <span className="text-amber-300/80">Choose an available model to begin.</span>
        ) : null}
        <span>Private by design</span>
        <span className="h-3 w-px bg-white/10" />
        <span>History synced to Supabase</span>
      </div>
    </div>
  );
}
