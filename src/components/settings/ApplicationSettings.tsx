import { useMemo, useState } from "react";
import {
  Activity,
  AppWindow,
  Check,
  Clipboard,
  Database,
  Globe2,
  KeyRound,
  Lock,
  RefreshCw,
  Server,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { appConfig } from "../../lib/config";
import { useProviders, useSettingsSummary } from "../../hooks/queries";
import { useToast } from "../../context/ToastContext";
import { Spinner } from "../ui/Loading";
import {
  Pill,
  SettingsNotice,
  SettingsRow,
  SettingsSection,
  SettingsStack,
} from "./SettingsUI";

function statusTone(status: string | undefined) {
  if (status === "ok") return "success" as const;
  if (status === "degraded") return "warning" as const;
  return "danger" as const;
}

export function ApplicationSettings() {
  const toast = useToast();
  const health = useSettingsSummary();
  const providersQuery = useProviders();
  const [copied, setCopied] = useState(false);

  const providers = providersQuery.data ?? [];
  const enabledProviders = providers.filter((provider) => provider.enabled).length;
  const healthData = health.data;

  const diagnostics = useMemo(
    () => ({
      application: "AKTO AI",
      appVersion: appConfig.version,
      environment: import.meta.env.PROD ? "production" : "development",
      origin: window.location.origin,
      api: healthData
        ? {
            status: healthData.status,
            configured: healthData.configured,
            database: healthData.database,
            service: healthData.service,
            version: healthData.version,
            checkedAt: healthData.time,
            missingVariables: healthData.missing,
          }
        : null,
      providers: {
        total: providers.length,
        enabled: enabledProviders,
      },
      userAgent: navigator.userAgent,
      generatedAt: new Date().toISOString(),
    }),
    [enabledProviders, healthData, providers.length],
  );

  const copyDiagnostics = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(diagnostics, null, 2));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
      toast.success("Diagnostics copied", "No API keys or secrets are included.");
    } catch {
      toast.error("Could not copy", "Your browser blocked clipboard access.");
    }
  };

  const checkedAt = healthData?.time
    ? new Date(healthData.time).toLocaleString()
    : "Not checked yet";

  return (
    <SettingsStack>
      <SettingsSection
        title="Runtime health"
        description="Public, secret-free status reported by the AKTO API."
        icon={<Activity size={15} />}
        action={
          <button
            type="button"
            className="btn-secondary"
            onClick={() => void health.refetch()}
            disabled={health.isFetching}
          >
            {health.isFetching ? <Spinner size={13} /> : <RefreshCw size={13} />}
            Recheck
          </button>
        }
      >
        {health.isLoading ? (
          <div className="flex items-center justify-center gap-2 py-7 text-[11.5px] text-mist-400">
            <Spinner size={14} className="text-azure-400" />
            Checking the API…
          </div>
        ) : health.isError ? (
          <div className="rounded-lg border border-red-400/15 bg-red-500/[0.05] px-3.5 py-3">
            <p className="text-[11.5px] font-medium text-red-300">
              The AKTO API could not be reached
            </p>
            <p className="mt-0.5 text-[10.5px] leading-relaxed text-mist-500">
              {health.error instanceof Error
                ? health.error.message
                : "Check the deployment and try again."}
            </p>
          </div>
        ) : healthData ? (
          <div className="space-y-3">
            <div className="grid gap-2 sm:grid-cols-3">
              <div className="rounded-lg border border-white/[0.07] bg-ink-950/40 px-3.5 py-3">
                <p className="text-[8.5px] font-semibold uppercase tracking-[0.11em] text-mist-600">
                  API status
                </p>
                <div className="mt-1.5">
                  <Pill tone={statusTone(healthData.status)}>
                    {healthData.status === "ok" ? "Operational" : healthData.status}
                  </Pill>
                </div>
              </div>
              <div className="rounded-lg border border-white/[0.07] bg-ink-950/40 px-3.5 py-3">
                <p className="text-[8.5px] font-semibold uppercase tracking-[0.11em] text-mist-600">
                  Database
                </p>
                <div className="mt-1.5">
                  <Pill
                    tone={
                      healthData.database === "ok"
                        ? "success"
                        : healthData.database === "unavailable"
                          ? "danger"
                          : "warning"
                    }
                  >
                    {healthData.database === "ok"
                      ? "Reachable"
                      : healthData.database === "unavailable"
                        ? "Unavailable"
                        : "Not configured"}
                  </Pill>
                </div>
              </div>
              <div className="rounded-lg border border-white/[0.07] bg-ink-950/40 px-3.5 py-3">
                <p className="text-[8.5px] font-semibold uppercase tracking-[0.11em] text-mist-600">
                  Server config
                </p>
                <div className="mt-1.5">
                  <Pill tone={healthData.configured ? "success" : "warning"}>
                    {healthData.configured ? "Complete" : "Incomplete"}
                  </Pill>
                </div>
              </div>
            </div>

            <div className="divide-y divide-white/[0.055]">
              <SettingsRow title="Service" description={healthData.service}>
                <code className="rounded border border-white/[0.07] bg-white/[0.03] px-2 py-1 font-mono text-[10px] text-mist-300">
                  v{healthData.version}
                </code>
              </SettingsRow>
              <SettingsRow title="Last checked" description={checkedAt}>
                <span className="text-[10.5px] text-mist-500">Server UTC</span>
              </SettingsRow>
            </div>

            {healthData.missing.length > 0 ? (
              <SettingsNotice tone="warning" title="Missing server variables">
                The deployment is running in degraded mode. Add{" "}
                {healthData.missing.map((name, index) => (
                  <span key={name}>
                    {index > 0 ? ", " : ""}
                    <code className="font-mono text-amber-200">{name}</code>
                  </span>
                ))}{" "}
                in Vercel. Values are never returned by the API.
              </SettingsNotice>
            ) : null}
          </div>
        ) : null}
      </SettingsSection>

      <SettingsSection
        title="Deployment"
        description="This build runs as a static Vite application with serverless API routes."
        icon={<Server size={15} />}
      >
        <div className="divide-y divide-white/[0.055]">
          <SettingsRow title="Application version" description="Included in diagnostics exports.">
            <code className="font-mono text-[10.5px] text-mist-300">v{appConfig.version}</code>
          </SettingsRow>
          <SettingsRow title="Environment" description="Build mode reported by Vite.">
            <Pill tone={import.meta.env.PROD ? "info" : "warning"}>
              {import.meta.env.PROD ? "Production" : "Development"}
            </Pill>
          </SettingsRow>
          <SettingsRow title="Browser origin" description="The only origin this client calls for API routes.">
            <span className="max-w-[260px] truncate font-mono text-[10px] text-mist-400">
              {window.location.origin}
            </span>
          </SettingsRow>
          <SettingsRow
            title="Providers"
            description="Configured in the server-only provider table."
          >
            <span className="text-[11px] text-mist-300">
              {enabledProviders} enabled · {providers.length} total
            </span>
          </SettingsRow>
        </div>
      </SettingsSection>

      <SettingsSection
        title="Security model"
        description="The boundaries that keep a single-owner workspace private."
        icon={<ShieldCheck size={15} />}
      >
        <div className="grid gap-2 sm:grid-cols-2">
          {[
            {
              icon: Lock,
              title: "Owner-only by default",
              body: "Every provider and chat route verifies the Supabase session and compares the user ID with OWNER_USER_ID server-side.",
            },
            {
              icon: KeyRound,
              title: "Encrypted credentials",
              body: "API keys are stored as AES-256-GCM ciphertext with a deployment-only key. Plaintext never returns to the browser.",
            },
            {
              icon: Database,
              title: "RLS everywhere",
              body: "Conversations, messages, profiles, and preferences are protected by row-level security. Provider rows are server-only.",
            },
            {
              icon: Sparkles,
              title: "Honest reasoning",
              body: "LOW, HIGH, and MAX map only to documented parameters. Unsupported models receive no reasoning parameter, and the UI explains why.",
            },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="rounded-lg border border-white/[0.065] bg-ink-950/30 px-3.5 py-3"
              >
                <div className="flex items-center gap-2">
                  <Icon size={13} className="text-azure-300" />
                  <p className="text-[11.5px] font-semibold text-mist-200">
                    {item.title}
                  </p>
                </div>
                <p className="mt-1.5 text-[10.5px] leading-relaxed text-mist-500">
                  {item.body}
                </p>
              </div>
            );
          })}
        </div>
      </SettingsSection>

      <SettingsSection
        title="Diagnostics"
        description="Copy a secret-free snapshot for troubleshooting or support."
        icon={<Clipboard size={15} />}
        action={
          <button type="button" className="btn-secondary" onClick={() => void copyDiagnostics()}>
            {copied ? <Check size={13} className="text-emerald-400" /> : <Clipboard size={13} />}
            {copied ? "Copied" : "Copy diagnostics"}
          </button>
        }
      >
        <div className="space-y-2">
          <div className="flex items-center gap-2 text-[10.5px] text-mist-500">
            <Globe2 size={12} />
            Includes app version, health flags, environment, origin, provider counts, and
            user agent.
          </div>
          <pre className="max-h-[220px] overflow-auto rounded-lg border border-white/[0.06] bg-ink-950/60 p-3 font-mono text-[10px] leading-relaxed text-mist-400">
{JSON.stringify(diagnostics, null, 2)}
          </pre>
        </div>
      </SettingsSection>

      <SettingsNotice tone="neutral" icon={<AppWindow size={15} />} title="Deployment runbook">
        Database migrations live in <code className="font-mono text-mist-300">supabase/migrations</code>.
        Server secrets belong in Vercel only. Never add the service-role key or credential
        encryption key to a <code className="font-mono text-mist-300">VITE_</code> variable,
        and never commit a populated <code className="font-mono text-mist-300">.env</code>.
      </SettingsNotice>
    </SettingsStack>
  );
}
