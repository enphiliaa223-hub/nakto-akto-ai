import type { ReactNode } from "react";
import { clsx } from "clsx";

export type PillTone =
  | "neutral"
  | "success"
  | "warning"
  | "danger"
  | "info"
  | "muted";

const PILL_TONES: Record<PillTone, string> = {
  neutral: "border-white/[0.09] bg-white/[0.04] text-mist-300",
  success: "border-emerald-400/15 bg-emerald-400/[0.07] text-emerald-300",
  warning: "border-amber-400/15 bg-amber-400/[0.07] text-amber-300",
  danger: "border-red-400/15 bg-red-500/[0.07] text-red-300",
  info: "border-azure-400/20 bg-azure-500/[0.09] text-azure-200",
  muted: "border-white/[0.06] bg-white/[0.02] text-mist-500",
};

export function Pill({
  tone = "neutral",
  children,
  className,
}: {
  tone?: PillTone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={clsx(
        "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[9.5px] font-semibold uppercase tracking-[0.07em]",
        PILL_TONES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function SettingsSection({
  title,
  description,
  icon,
  action,
  children,
  bodyClassName,
}: {
  title: string;
  description?: string;
  icon?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  bodyClassName?: string;
}) {
  return (
    <section className="overflow-hidden rounded-xl border border-white/[0.075] bg-ink-850/70 shadow-[inset_0_1px_0_rgba(255,255,255,0.025)]">
      <div className="flex items-start justify-between gap-4 border-b border-white/[0.065] px-4 py-3.5 sm:px-5">
        <div className="flex min-w-0 items-start gap-3">
          {icon ? (
            <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/[0.07] bg-white/[0.03] text-mist-300">
              {icon}
            </div>
          ) : null}
          <div className="min-w-0">
            <h2 className="font-display text-[14px] font-semibold tracking-[-0.015em] text-mist-100">
              {title}
            </h2>
            {description ? (
              <p className="mt-0.5 text-[11.5px] leading-relaxed text-mist-500">
                {description}
              </p>
            ) : null}
          </div>
        </div>
        {action ? <div className="shrink-0">{action}</div> : null}
      </div>
      <div className={clsx("px-4 py-4 sm:px-5", bodyClassName)}>{children}</div>
    </section>
  );
}

export function SettingsRow({
  title,
  description,
  children,
  className,
}: {
  title: string;
  description?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={clsx(
        "flex flex-col gap-2.5 py-3.5 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between sm:gap-8",
        className,
      )}
    >
      <div className="min-w-0 max-w-[560px]">
        <p className="text-[12.5px] font-medium text-mist-200">{title}</p>
        {description ? (
          <p className="mt-0.5 text-[11px] leading-relaxed text-mist-500">
            {description}
          </p>
        ) : null}
      </div>
      <div className="flex shrink-0 items-center gap-2">{children}</div>
    </div>
  );
}

export function SettingsStack({ children }: { children: ReactNode }) {
  return <div className="space-y-4 sm:space-y-5">{children}</div>;
}

export function SettingsNotice({
  tone = "neutral",
  icon,
  title,
  children,
}: {
  tone?: PillTone;
  icon?: ReactNode;
  title?: string;
  children: ReactNode;
}) {
  const tones: Record<PillTone, string> = {
    neutral: "border-white/[0.07] bg-white/[0.02]",
    success: "border-emerald-400/12 bg-emerald-400/[0.04]",
    warning: "border-amber-400/12 bg-amber-400/[0.04]",
    danger: "border-red-400/12 bg-red-500/[0.04]",
    info: "border-azure-400/15 bg-azure-500/[0.04]",
    muted: "border-white/[0.05] bg-white/[0.015]",
  };
  return (
    <div className={clsx("rounded-lg border px-3.5 py-3", tones[tone])}>
      <div className="flex gap-2.5">
        {icon ? <div className="mt-0.5 shrink-0 text-mist-400">{icon}</div> : null}
        <div className="min-w-0">
          {title ? (
            <p className="text-[11.5px] font-semibold text-mist-200">{title}</p>
          ) : null}
          <div
            className={clsx(
              "text-[11px] leading-relaxed text-mist-400",
              title && "mt-0.5",
            )}
          >
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}

export function Toggle({
  checked,
  onChange,
  disabled,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={clsx(
        "relative h-[22px] w-[38px] shrink-0 rounded-full border transition-colors duration-150 focus-ring disabled:opacity-40",
        checked
          ? "border-azure-400/40 bg-azure-500/80"
          : "border-white/[0.1] bg-white/[0.06]",
      )}
    >
      <span
        className={clsx(
          "absolute top-[2px] h-[16px] w-[16px] rounded-full bg-white shadow-sm transition-transform duration-150",
          checked ? "left-[19px]" : "left-[3px]",
        )}
      />
    </button>
  );
}
