import { Link, useSearchParams } from "react-router-dom";
import {
  AppWindow,
  ArrowLeft,
  Cpu,
  Gauge,
  KeyRound,
  Menu,
  Palette,
  ShieldCheck,
  SlidersHorizontal,
  UserRound,
} from "lucide-react";
import { clsx } from "clsx";
import { useShell } from "../layout/ShellContext";
import { GeneralSettings } from "./GeneralSettings";
import { ProvidersSettings } from "./ProvidersSettings";
import { ModelsSettings } from "./ModelsSettings";
import { AccountSettings } from "./AccountSettings";
import { ApplicationSettings } from "./ApplicationSettings";
import { AppearanceSettings } from "./AppearanceSettings";
import { UsageSettings } from "./UsageSettings";
import { Pill } from "./SettingsUI";

type SettingsTab =
  | "general"
  | "appearance"
  | "usage"
  | "providers"
  | "models"
  | "account"
  | "application";

const TABS: Array<{
  id: SettingsTab;
  label: string;
  description: string;
  icon: typeof SlidersHorizontal;
}> = [
  {
    id: "general",
    label: "General",
    description: "Profile, defaults, reasoning, theme",
    icon: SlidersHorizontal,
  },
  {
    id: "appearance",
    label: "Appearance",
    description: "Backgrounds and visual identity",
    icon: Palette,
  },
  {
    id: "usage",
    label: "Token",
    description: "Usage, budgets, category spend",
    icon: Gauge,
  },
  {
    id: "providers",
    label: "AI Providers",
    description: "Keys, endpoints, connection tests",
    icon: KeyRound,
  },
  {
    id: "models",
    label: "Models",
    description: "Catalogs and manual model IDs",
    icon: Cpu,
  },
  {
    id: "account",
    label: "Account",
    description: "Owner identity and sessions",
    icon: UserRound,
  },
  {
    id: "application",
    label: "Application",
    description: "Health, security, diagnostics",
    icon: AppWindow,
  },
];

function parseTab(value: string | null): SettingsTab {
  return TABS.some((tab) => tab.id === value)
    ? (value as SettingsTab)
    : "general";
}

export function SettingsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const shell = useShell();
  const tab = parseTab(searchParams.get("tab"));

  const selectTab = (next: SettingsTab) => {
    const params = new URLSearchParams(searchParams);
    if (next === "general") params.delete("tab");
    else params.set("tab", next);
    setSearchParams(params, { replace: true });
    document.getElementById("settings-scroll")?.scrollTo({ top: 0 });
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-ink-950">
      <header className="relative z-20 shrink-0 border-b border-white/[0.06] bg-ink-950/90 backdrop-blur-xl">
        <div className="mx-auto flex h-[57px] w-full max-w-[1200px] items-center gap-2.5 px-3 sm:px-6">
          <button
            type="button"
            className="icon-button -ml-1 md:hidden"
            onClick={shell.openSidebar}
            aria-label="Open conversation menu"
          >
            <Menu size={18} />
          </button>
          <Link
            to="/"
            className="icon-button hidden sm:inline-flex"
            aria-label="Back to chat"
            title="Back to chat"
          >
            <ArrowLeft size={16} />
          </Link>
          <div className="min-w-0 flex-1">
            <h1 className="font-display text-[14px] font-semibold tracking-[-0.015em] text-mist-100">
              Settings
            </h1>
            <p className="mt-0.5 flex items-center gap-1.5 text-[9px] font-medium uppercase tracking-[0.09em] text-mist-600">
              <ShieldCheck size={8} />
              Owner-only configuration
            </p>
          </div>
          <Link to="/" className="btn-secondary sm:hidden">
            <ArrowLeft size={14} />
            Chat
          </Link>
          <Pill tone="success" className="hidden sm:inline-flex">
            <ShieldCheck size={10} />
            Private
          </Pill>
        </div>
      </header>

      <div id="settings-scroll" className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-[1200px] px-3 py-4 pb-12 sm:px-6 sm:py-6 lg:py-7">
          <div className="flex flex-col gap-5 lg:flex-row lg:gap-8">
            <nav
              className="shrink-0 lg:sticky lg:top-0 lg:w-[208px] lg:self-start"
              aria-label="Settings sections"
            >
              <div className="-mx-3 flex gap-1.5 overflow-x-auto px-3 pb-1 sm:mx-0 sm:px-0 lg:block lg:space-y-1 lg:overflow-visible lg:pb-0">
                {TABS.map((item) => {
                  const Icon = item.icon;
                  const active = item.id === tab;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => selectTab(item.id)}
                      aria-current={active ? "page" : undefined}
                      className={clsx(
                        "flex shrink-0 items-center gap-2.5 rounded-lg px-3 py-2 text-left transition-colors lg:w-full lg:items-start lg:py-2.5",
                        active
                          ? "bg-white/[0.065] text-mist-100"
                          : "text-mist-400 hover:bg-white/[0.035] hover:text-mist-200",
                      )}
                    >
                      <Icon
                        size={15}
                        className={clsx(
                          "mt-0.5 shrink-0",
                          active ? "text-azure-300" : "text-mist-500",
                        )}
                      />
                      <span className="min-w-0">
                        <span className="block whitespace-nowrap text-[11.5px] font-semibold lg:whitespace-normal">
                          {item.label}
                        </span>
                        <span className="mt-0.5 hidden text-[10px] leading-relaxed text-mist-600 lg:block">
                          {item.description}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="mt-4 hidden rounded-lg border border-white/[0.06] bg-white/[0.015] px-3 py-2.5 lg:block">
                <p className="text-[9px] font-semibold uppercase tracking-[0.11em] text-mist-600">
                  Security
                </p>
                <p className="mt-1 text-[10px] leading-relaxed text-mist-500">
                  Provider keys are encrypted server-side and never returned to this
                  browser.
                </p>
              </div>
            </nav>

            <div className="min-w-0 max-w-[860px] flex-1">
              {tab === "general" ? <GeneralSettings /> : null}
              {tab === "appearance" ? <AppearanceSettings /> : null}
              {tab === "usage" ? <UsageSettings /> : null}
              {tab === "providers" ? (
                <ProvidersSettings onGoToModels={() => selectTab("models")} />
              ) : null}
              {tab === "models" ? (
                <ModelsSettings onGoToProviders={() => selectTab("providers")} />
              ) : null}
              {tab === "account" ? <AccountSettings /> : null}
              {tab === "application" ? <ApplicationSettings /> : null}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
