import { LoaderCircle } from "lucide-react";
import { clsx } from "clsx";
import { AktoMark } from "./AktoLogo";

export function Spinner({
  size = 16,
  className,
}: {
  size?: number;
  className?: string;
}) {
  return (
    <LoaderCircle
      size={size}
      className={clsx("animate-spin", className)}
      aria-hidden="true"
    />
  );
}

export function FullPageLoading({ label = "Opening your workspace" }: { label?: string }) {
  return (
    <div className="flex min-h-[100dvh] flex-col items-center justify-center gap-5 bg-ink-950">
      <div className="relative">
        <div className="absolute -inset-5 rounded-full bg-azure-500/[0.07] blur-xl" />
        <AktoMark size={42} className="relative" />
      </div>
      <div className="flex items-center gap-2 text-[12.5px] font-medium text-mist-400">
        <Spinner size={14} className="text-azure-400" />
        {label}
      </div>
    </div>
  );
}

export function InlineLoading({ label }: { label: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-8 text-[12.5px] text-mist-400">
      <Spinner size={14} className="text-azure-400" />
      {label}
    </div>
  );
}
