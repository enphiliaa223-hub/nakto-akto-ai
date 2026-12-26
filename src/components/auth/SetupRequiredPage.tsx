import { Settings2, TerminalSquare } from "lucide-react";
import { AktoLogo } from "../ui/AktoLogo";

export function SetupRequiredPage() {
  return (
    <div className="relative flex min-h-[100dvh] items-center justify-center overflow-hidden bg-ink-950 px-5 py-10">
      <div className="pointer-events-none absolute inset-0 akto-grid opacity-60" />
      <div className="relative w-full max-w-[680px]">
        <div className="mb-8 flex justify-center">
          <AktoLogo markSize={36} />
        </div>
        <div className="rounded-2xl border border-white/[0.09] bg-ink-850/90 p-6 shadow-panel sm:p-8">
          <div className="mb-5 flex h-10 w-10 items-center justify-center rounded-xl border border-amber-400/15 bg-amber-400/[0.07] text-amber-300">
            <Settings2 size={18} />
          </div>
          <h1 className="font-display text-[24px] font-semibold tracking-[-0.035em] text-mist-50">
            Configuration required
          </h1>
          <p className="mt-2 max-w-[560px] text-[13.5px] leading-relaxed text-mist-400">
            This AKTO AI build is missing its public Supabase configuration. Add both
            variables in Vercel, then redeploy so Vite can include them in the static
            bundle.
          </p>

          <div className="mt-6 space-y-2.5">
            {["VITE_SUPABASE_URL", "VITE_SUPABASE_ANON_KEY"].map((name) => (
              <div
                key={name}
                className="flex items-center justify-between gap-4 rounded-lg border border-white/[0.07] bg-ink-950/50 px-3.5 py-3"
              >
                <code className="font-mono text-[11.5px] text-mist-200">{name}</code>
                <span className="rounded border border-amber-400/15 bg-amber-400/[0.06] px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-amber-300">
                  Missing
                </span>
              </div>
            ))}
          </div>

          <div className="mt-6 rounded-lg border border-white/[0.07] bg-white/[0.02] p-4">
            <div className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.1em] text-mist-300">
              <TerminalSquare size={14} />
              Server secrets
            </div>
            <p className="text-[12px] leading-relaxed text-mist-500">
              The server also requires Supabase's service-role key, the owner user ID,
              and a 32-byte credential encryption key. See{" "}
              <code className="font-mono text-mist-300">README.md</code> and{" "}
              <code className="font-mono text-mist-300">.env.example</code>. Never expose
              the service-role key or encryption key through a VITE_ variable.
            </p>
          </div>

          <p className="mt-6 text-[11px] text-mist-500">
            After configuration, reload this page. No account-bootstrap endpoint exists.
          </p>
        </div>
      </div>
    </div>
  );
}
