import { LogOut, ShieldX } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { AktoLogo } from "../ui/AktoLogo";

export function AccessDeniedPage() {
  const { user, signOut } = useAuth();
  return (
    <div className="relative flex min-h-[100dvh] items-center justify-center overflow-hidden bg-ink-950 px-5">
      <div className="pointer-events-none absolute inset-0 akto-grid opacity-60" />
      <div className="relative w-full max-w-[480px] rounded-2xl border border-white/[0.09] bg-ink-850 p-7 text-center shadow-panel">
        <div className="mb-7 flex justify-center">
          <AktoLogo markSize={34} />
        </div>
        <div className="mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded-xl border border-red-400/15 bg-red-500/[0.07] text-red-400">
          <ShieldX size={20} />
        </div>
        <h1 className="font-display text-[22px] font-semibold tracking-[-0.03em] text-mist-50">
          Workspace access denied
        </h1>
        <p className="mx-auto mt-2 max-w-[340px] text-[13px] leading-relaxed text-mist-400">
          You are signed in, but this account is not the authorized AKTO owner.
          Private data and provider settings remain inaccessible.
        </p>
        <div className="mt-5 rounded-lg border border-white/[0.07] bg-ink-950/50 px-3 py-2.5 text-[11.5px] text-mist-400">
          Session user{" "}
          <span className="font-mono text-[10.5px] text-mist-200">
            {user ? `${user.id.slice(0, 8)}…` : "unknown"}
          </span>
        </div>
        <button
          type="button"
          className="btn-secondary mt-6 w-full"
          onClick={() => void signOut()}
        >
          <LogOut size={14} />
          Sign out
        </button>
      </div>
    </div>
  );
}

export function AuthErrorPage({
  message,
  onRetry,
  onSignOut,
}: {
  message: string;
  onRetry: () => void;
  onSignOut: () => void;
}) {
  return (
    <div className="relative flex min-h-[100dvh] items-center justify-center overflow-hidden bg-ink-950 px-5">
      <div className="pointer-events-none absolute inset-0 akto-grid opacity-60" />
      <div className="relative w-full max-w-[480px] rounded-2xl border border-white/[0.09] bg-ink-850 p-7 text-center shadow-panel">
        <div className="mb-7 flex justify-center">
          <AktoLogo markSize={34} />
        </div>
        <h1 className="font-display text-[21px] font-semibold tracking-[-0.03em] text-mist-50">
          Could not verify owner access
        </h1>
        <p className="mx-auto mt-2 max-w-[350px] text-[13px] leading-relaxed text-mist-400">
          {message}
        </p>
        <div className="mt-6 grid grid-cols-2 gap-2">
          <button type="button" className="btn-secondary" onClick={onSignOut}>
            Sign out
          </button>
          <button type="button" className="btn-primary" onClick={onRetry}>
            Try again
          </button>
        </div>
        <p className="mt-5 text-[10.5px] leading-relaxed text-mist-500">
          If this persists, verify that SUPABASE_SERVICE_ROLE_KEY and OWNER_USER_ID are
          set correctly for the deployment.
        </p>
      </div>
    </div>
  );
}
