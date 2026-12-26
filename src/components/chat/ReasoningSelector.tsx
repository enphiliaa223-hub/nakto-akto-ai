import { useEffect, useRef, useState } from "react";
import {
  BrainCircuit,
  Check,
  ChevronDown,
  Gauge,
  Info,
  TriangleAlert,
} from "lucide-react";
import { clsx } from "clsx";
import type {
  ProviderModel,
  ReasoningPreset,
} from "../../../shared/types";
import { reasoningDescription } from "../../lib/models";

const PRESETS: ReasoningPreset[] = ["low", "high", "max"];

function EffortBars({ level }: { level: ReasoningPreset }) {
  const count = level === "low" ? 1 : level === "high" ? 2 : 3;
  return (
    <span className="flex items-end gap-[2px]" aria-hidden="true">
      {[1, 2, 3].map((bar) => (
        <span
          key={bar}
          className={clsx(
            "w-[3px] rounded-sm",
            bar === 1 && "h-[5px]",
            bar === 2 && "h-[8px]",
            bar === 3 && "h-[11px]",
            bar <= count ? "bg-azure-400" : "bg-white/15",
          )}
        />
      ))}
    </span>
  );
}

export function ReasoningSelector({
  preset,
  onChange,
  model,
  disabled,
}: {
  preset: ReasoningPreset;
  onChange: (preset: ReasoningPreset) => void;
  model: ProviderModel | null;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const supported = model?.capabilities.reasoning;
  const note = model?.capabilities.reasoningNote;

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        className={clsx(
          "flex h-[38px] items-center gap-2 rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 text-mist-200 transition-colors hover:border-white/[0.14] hover:bg-white/[0.05]",
          disabled && "pointer-events-none opacity-50",
        )}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`Reasoning preset: ${preset.toUpperCase()}`}
        disabled={disabled}
      >
        <Gauge size={13} className="text-mist-500" />
        <span className="text-[10px] font-bold tracking-[0.07em]">{preset.toUpperCase()}</span>
        <span
          className={clsx(
            "h-1.5 w-1.5 rounded-full",
            supported === true
              ? "bg-emerald-400"
              : supported === false
                ? "bg-amber-400/70"
                : "bg-mist-600",
          )}
          aria-hidden="true"
        />
        <ChevronDown
          size={12}
          className={clsx(
            "text-mist-500 transition-transform",
            open && "rotate-180",
          )}
        />
      </button>

      {open ? (
        <div
          className="absolute right-0 top-[calc(100%+8px)] z-50 w-[min(320px,calc(100vw-24px))] animate-scale-in overflow-hidden rounded-xl border border-white/[0.11] bg-ink-800 p-2 shadow-panel"
          role="dialog"
          aria-label="Reasoning preset"
        >
          <div className="px-2 pb-2 pt-1">
            <p className="text-[10px] font-semibold uppercase tracking-[0.11em] text-mist-400">
              Reasoning effort
            </p>
            <p className="mt-1 text-[10.5px] leading-relaxed text-mist-500">
              Mapped to real parameters when the selected model supports them.
            </p>
          </div>

          <div className="space-y-0.5" role="radiogroup" aria-label="Reasoning effort">
            {PRESETS.map((option) => {
              const selected = option === preset;
              return (
                <button
                  key={option}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => {
                    onChange(option);
                    setOpen(false);
                  }}
                  className={clsx(
                    "flex w-full items-start gap-3 rounded-lg px-2.5 py-2.5 text-left transition-colors",
                    selected ? "bg-azure-500/[0.09]" : "hover:bg-white/[0.04]",
                  )}
                >
                  <span
                    className={clsx(
                      "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border",
                      selected
                        ? "border-azure-400/25 bg-azure-500/10"
                        : "border-white/[0.08] bg-white/[0.025]",
                    )}
                  >
                    <EffortBars level={option} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="text-[11.5px] font-semibold tracking-[0.04em] text-mist-100">
                        {option.toUpperCase()}
                      </span>
                      {selected ? (
                        <Check size={12} className="text-azure-400" />
                      ) : null}
                    </span>
                    <span className="mt-0.5 block text-[10.5px] leading-relaxed text-mist-500">
                      {reasoningDescription(option)}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>

          <div className="mt-2 rounded-lg border border-white/[0.06] bg-ink-950/40 px-2.5 py-2">
            <div className="flex items-start gap-2">
              {supported === false ? (
                <TriangleAlert size={12} className="mt-0.5 shrink-0 text-amber-400" />
              ) : (
                <Info size={12} className="mt-0.5 shrink-0 text-mist-500" />
              )}
              <div>
                <p className="text-[10px] font-medium text-mist-300">
                  {!model
                    ? "Select a model to verify support"
                    : supported
                      ? "Reasoning controls available"
                      : "Reasoning controls unavailable"}
                </p>
                <p className="mt-0.5 text-[9.5px] leading-relaxed text-mist-500">
                  {!model
                    ? "AKTO sends reasoning parameters only after verifying model capability."
                    : note ??
                      "The preset is saved, but no unsupported parameter is sent."}
                </p>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function ReasoningSummaryIcon() {
  return <BrainCircuit size={14} />;
}
