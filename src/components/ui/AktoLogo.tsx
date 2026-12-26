import { clsx } from "clsx";

export function AktoMark({
  size = 30,
  className,
}: {
  size?: number;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect width="64" height="64" rx="15" fill="#0d121b" />
      <rect
        x="1"
        y="1"
        width="62"
        height="62"
        rx="14"
        stroke="rgba(148,171,210,0.16)"
        strokeWidth="1.5"
      />
      <path
        d="M18 45L29.5 18H34.5L46 45"
        stroke="#eaf0fb"
        strokeWidth="4.2"
        strokeLinecap="square"
      />
      <path d="M24 35H40" stroke="#4d82ff" strokeWidth="4.2" />
      <rect x="38.5" y="13.5" width="6" height="6" rx="1" fill="#4d82ff" />
    </svg>
  );
}

export function AktoLogo({
  compact = false,
  markSize = 30,
  className,
}: {
  compact?: boolean;
  markSize?: number;
  className?: string;
}) {
  return (
    <div className={clsx("flex items-center gap-2.5", className)}>
      <AktoMark size={markSize} />
      {!compact ? (
        <div className="flex items-baseline gap-1.5">
          <span className="font-display text-[16px] font-bold tracking-[-0.045em] text-mist-50">
            AKTO
          </span>
          <span className="text-[9px] font-bold uppercase tracking-[0.18em] text-azure-400">
            AI
          </span>
        </div>
      ) : null}
    </div>
  );
}
