import { useEffect, useRef, useState, type FormEvent } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { ArrowRight, Eye, EyeOff, KeyRound, ShieldCheck } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { AktoLogo } from "../ui/AktoLogo";
import { Spinner } from "../ui/Loading";

function safeNext(value: unknown): string {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//")) {
    return "/";
  }
  if (value.startsWith("/login")) return "/";
  return value;
}

export function LoginPage() {
  const { status, signIn } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const inputRef = useRef<HTMLInputElement>(null);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const nextPath = safeNext(
    (location.state as { from?: unknown } | null)?.from ??
      new URLSearchParams(location.search).get("next"),
  );

  useEffect(() => {
    if (status === "owner") {
      navigate(nextPath, { replace: true });
    }
  }, [status, navigate, nextPath]);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  if (status === "owner") {
    return <Navigate to={nextPath} replace />;
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!password) {
      setError("Enter your password.");
      return;
    }

    setBusy(true);
    try {
      await signIn(password);
      setPassword("");
      navigate(nextPath, { replace: true });
    } catch (submitError) {
      setError(
        submitError instanceof Error ? submitError.message : "Sign-in failed.",
      );
      setPassword("");
      inputRef.current?.focus();
    } finally {
      setBusy(false);
    }
  };

  const loading = busy || status === "verifying";

  return (
    <div className="relative flex min-h-[100dvh] items-center justify-center overflow-hidden bg-ink-950 px-5 py-10">
      <div className="pointer-events-none absolute inset-0 akto-grid opacity-60" />
      <div className="pointer-events-none absolute left-1/2 top-[-32%] h-[520px] w-[520px] -translate-x-1/2 rounded-full bg-azure-600/[0.06] blur-[120px]" />

      <main className="relative w-full max-w-[380px]">
        <div className="mb-9 flex justify-center">
          <AktoLogo markSize={32} />
        </div>

        <div className="rounded-2xl border border-white/[0.09] bg-ink-850/85 p-7 shadow-panel backdrop-blur-xl sm:p-8">
          <div className="mb-7 text-center">
            <div className="mx-auto mb-5 flex h-10 w-10 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.035] text-mist-200">
              <KeyRound size={17} />
            </div>
            <h1 className="font-display text-[23px] font-semibold tracking-[-0.035em] text-mist-50">
              Welcome back
            </h1>
            <p className="mt-1.5 text-[12.5px] leading-relaxed text-mist-400">
              Enter the owner password to open your private workspace.
            </p>
          </div>

          {error ? (
            <div
              role="alert"
              aria-live="polite"
              className="mb-4 rounded-lg border border-red-400/15 bg-red-500/[0.07] px-3 py-2.5 text-[12px] leading-relaxed text-red-300"
            >
              {error}
            </div>
          ) : null}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="password" className="label">
                Password
              </label>
              <div className="relative">
                <input
                  ref={inputRef}
                  id="password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  autoCapitalize="none"
                  spellCheck={false}
                  className="field pr-11"
                  placeholder="Enter your password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  disabled={loading}
                  required
                />
                <button
                  type="button"
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-mist-500 transition-colors hover:bg-white/5 hover:text-mist-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-azure-500/50"
                  onClick={() => setShowPassword((current) => !current)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  aria-pressed={showPassword}
                  tabIndex={0}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              className="btn-primary mt-1 h-10 w-full text-[13px]"
              disabled={loading}
            >
              {loading ? (
                <>
                  <Spinner size={14} />
                  Signing in…
                </>
              ) : (
                <>
                  Enter workspace
                  <ArrowRight size={14} />
                </>
              )}
            </button>
          </form>

          <div className="mt-6 flex items-center justify-center gap-1.5 border-t border-white/[0.06] pt-4 text-[10.5px] text-mist-600">
            <ShieldCheck size={12} className="text-mist-500" />
            Owner-only access · No public registration
          </div>
        </div>

        <p className="mt-6 text-center text-[10.5px] tracking-wide text-mist-600">
          AKTO AI · Private deployment
        </p>
      </main>
    </div>
  );
}
