import { useEffect, useMemo, useState } from "react";
import {
  Database,
  Gauge,
  RefreshCw,
  Save,
  ShieldCheck,
  TriangleAlert,
} from "lucide-react";
import { clsx } from "clsx";
import type { TokenCategoryChoice } from "../../../shared/types";
import {
  TOKEN_CATEGORY_LABELS,
  budgetPreset,
  clampBudget,
  DEFAULT_TOKEN_BUDGET,
} from "../../lib/token-budget";
import { useTokenUsage, usePreferences, useSavePreferences } from "../../hooks/queries";
import { useToast } from "../../context/ToastContext";
import { friendlyError } from "../../lib/errors";
import { Spinner } from "../ui/Loading";
import {
  Pill,
  SettingsNotice,
  SettingsRow,
  SettingsSection,
  SettingsStack,
} from "./SettingsUI";

const PRESETS: Array<{
  id: "saver" | "balanced" | "quality";
  label: string;
  daily: number;
  monthly: number;
  description: string;
}> = [
  {
    id: "saver",
    label: "Super hemat",
    daily: 30_000,
    monthly: 400_000,
    description: "Default. Cocok untuk pemakaian harian dan model mahal.",
  },
  {
    id: "balanced",
    label: "Seimbang",
    daily: 80_000,
    monthly: 1_200_000,
    description: "Lebih banyak konteks untuk coding dan analisis.",
  },
  {
    id: "quality",
    label: "Intensif",
    daily: 200_000,
    monthly: 3_000_000,
    description: "Untuk sesi panjang. Tetap ada batas keras.",
  },
];

function formatTokens(value: number): string {
  return value.toLocaleString("id-ID");
}

function formatReset(value: string): string {
  return new Date(value).toLocaleString("id-ID", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function usageTone(percent: number): string {
  if (percent >= 90) return "bg-red-400";
  if (percent >= 70) return "bg-amber-400";
  return "bg-azure-400";
}

function UsageBar({
  used,
  budget,
  label,
}: {
  used: number;
  budget: number;
  label: string;
}) {
  const percent = budget > 0 ? Math.min(100, (used / budget) * 100) : 0;
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-[11px] font-medium text-mist-300">{label}</span>
        <span className="text-[10px] tabular-nums text-mist-500">
          {formatTokens(used)} / {formatTokens(budget)}
        </span>
      </div>
      <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-white/[0.06]">
        <div
          className={clsx("h-full rounded-full transition-[width]", usageTone(percent))}
          style={{ width: `${percent}%` }}
        />
      </div>
      <p className="mt-1 text-[9.5px] text-mist-600">
        {percent.toFixed(percent < 10 ? 1 : 0)}% terpakai
      </p>
    </div>
  );
}

export function UsageSettings() {
  const toast = useToast();
  const usageQuery = useTokenUsage();
  const preferencesQuery = usePreferences();
  const savePreferences = useSavePreferences();
  const usage = usageQuery.data;

  const [initialized, setInitialized] = useState(false);
  const [daily, setDaily] = useState<number>(DEFAULT_TOKEN_BUDGET.daily);
  const [monthly, setMonthly] = useState<number>(DEFAULT_TOKEN_BUDGET.monthly);

  useEffect(() => {
    if (!usage || initialized) return;
    setDaily(usage.dailyBudget);
    setMonthly(usage.monthlyBudget);
    setInitialized(true);
  }, [initialized, usage]);

  useEffect(() => {
    if (!initialized || usage) return;
    if (!preferencesQuery.data) return;
    setDaily(preferencesQuery.data.dailyTokenBudget);
    setMonthly(preferencesQuery.data.monthlyTokenBudget);
    setInitialized(true);
  }, [initialized, preferencesQuery.data, usage]);

  const editable = usage?.budgetEditable ?? false;
  const preset = budgetPreset(daily, monthly);
  const dirty =
    Boolean(usage) &&
    (daily !== usage!.dailyBudget || monthly !== usage!.monthlyBudget);
  const valid =
    Number.isFinite(daily) &&
    Number.isFinite(monthly) &&
    daily >= 1_000 &&
    daily <= 5_000_000 &&
    monthly >= 1_000 &&
    monthly <= 50_000_000 &&
    daily <= monthly;

  const categoryMax = useMemo(
    () => Math.max(1, ...(usage?.categories.map((item) => item.tokens) ?? [0])),
    [usage?.categories],
  );
  const dayMax = useMemo(
    () => Math.max(1, ...(usage?.daily.map((item) => item.tokens) ?? [0])),
    [usage?.daily],
  );

  const applyPreset = (next: (typeof PRESETS)[number]) => {
    setDaily(next.daily);
    setMonthly(next.monthly);
  };

  const handleSave = async () => {
    if (!valid) {
      toast.error(
        "Budget tidak valid",
        "Budget harian 1.000–5.000.000, bulanan 1.000–50.000.000, dan harian tidak boleh lebih besar dari bulanan.",
      );
      return;
    }
    try {
      await savePreferences.mutateAsync({
        dailyTokenBudget: clampBudget(daily, "daily", DEFAULT_TOKEN_BUDGET.daily),
        monthlyTokenBudget: clampBudget(
          monthly,
          "monthly",
          DEFAULT_TOKEN_BUDGET.monthly,
        ),
      });
      toast.success("Budget token disimpan", "Batas baru langsung berlaku di server.");
      void usageQuery.refetch();
    } catch (error) {
      toast.error("Could not save token budget", friendlyError(error));
    }
  };

  const loading = usageQuery.isLoading || preferencesQuery.isLoading;
  const categoryCaps = usage?.categoryCaps ?? [];

  return (
    <SettingsStack>
      <SettingsSection
        title="Token & biaya"
        description="Batas keras yang dihitung dari usage provider. Tidak ada token yang dipakai untuk membuka halaman ini."
        icon={<Gauge size={15} />}
        action={
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="btn-secondary"
              onClick={() => void usageQuery.refetch()}
              disabled={usageQuery.isFetching}
            >
              {usageQuery.isFetching ? (
                <Spinner size={13} />
              ) : (
                <RefreshCw size={13} />
              )}
              Refresh
            </button>
            <button
              type="button"
              className="btn-primary"
              onClick={() => void handleSave()}
              disabled={!editable || !dirty || !valid || savePreferences.isPending}
              title={
                editable
                  ? "Simpan batas token"
                  : "Jalankan migration token budget terlebih dahulu"
              }
            >
              {savePreferences.isPending ? <Spinner size={13} /> : <Save size={13} />}
              Save
            </button>
          </div>
        }
      >
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-8 text-[11.5px] text-mist-400">
            <Spinner size={14} className="text-azure-400" />
            Menghitung usage…
          </div>
        ) : usageQuery.isError ? (
          <SettingsNotice tone="danger" icon={<TriangleAlert size={14} />} title="Usage belum bisa dimuat">
            {friendlyError(usageQuery.error)}
          </SettingsNotice>
        ) : usage ? (
          <div className="space-y-4">
            {!usage.budgetEditable ? (
              <SettingsNotice
                tone="warning"
                icon={<Database size={14} />}
                title="Migration budget belum diterapkan"
              >
                Server tetap memakai batas super hemat {formatTokens(DEFAULT_TOKEN_BUDGET.daily)}{" "}
                token/hari dan {formatTokens(DEFAULT_TOKEN_BUDGET.monthly)} token/bulan.
                Jalankan{" "}
                <code className="rounded bg-black/25 px-1 py-0.5 text-[10px] text-mist-200">
                  20261027000000_token_budgets.sql
                </code>{" "}
                di Supabase untuk mengubahnya dari sini.
              </SettingsNotice>
            ) : null}

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-lg border border-white/[0.065] bg-white/[0.018] p-3.5">
                <UsageBar
                  used={usage.todayTokens}
                  budget={usage.dailyBudget}
                  label="Hari ini"
                />
                <div className="mt-2.5 flex items-center justify-between gap-2 text-[9.5px] text-mist-600">
                  <span>{usage.todayRequests} request</span>
                  <span>Reset {formatReset(usage.resetAt.daily)}</span>
                </div>
              </div>
              <div className="rounded-lg border border-white/[0.065] bg-white/[0.018] p-3.5">
                <UsageBar
                  used={usage.monthTokens}
                  budget={usage.monthlyBudget}
                  label="Bulan ini"
                />
                <div className="mt-2.5 flex items-center justify-between gap-2 text-[9.5px] text-mist-600">
                  <span>{usage.monthRequests} request</span>
                  <span>Reset {formatReset(usage.resetAt.monthly)}</span>
                </div>
              </div>
            </div>

            <div className="rounded-lg border border-white/[0.065] bg-white/[0.018] p-3.5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-[11.5px] font-medium text-mist-200">7 hari terakhir</p>
                  <p className="mt-0.5 text-[10px] text-mist-500">
                    Total token aktual yang dilaporkan provider.
                  </p>
                </div>
                <Pill tone="neutral">UTC</Pill>
              </div>
              <div className="mt-3 flex h-20 items-end gap-1.5">
                {usage.daily.map((day) => {
                  const height = Math.max(4, (day.tokens / dayMax) * 100);
                  return (
                    <div key={day.date} className="flex min-w-0 flex-1 flex-col items-center gap-1">
                      <div className="flex h-14 w-full items-end">
                        <div
                          className="w-full rounded-sm bg-azure-400/70"
                          style={{ height: `${height}%` }}
                          title={`${day.date}: ${formatTokens(day.tokens)} token`}
                        />
                      </div>
                      <span className="text-[8px] text-mist-600">
                        {new Date(`${day.date}T00:00:00Z`).toLocaleDateString("id-ID", {
                          weekday: "short",
                        })}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        ) : null}
      </SettingsSection>

      <SettingsSection
        title="Batas penggunaan"
        description="Semakin kecil batas, semakin kecil risiko tagihan tak terduga. Server menolak request sebelum memanggil provider jika budget tidak cukup."
        icon={<ShieldCheck size={15} />}
      >
        <div className="space-y-4">
          <div className="grid gap-2 sm:grid-cols-3">
            {PRESETS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => applyPreset(item)}
                disabled={!editable}
                className={clsx(
                  "rounded-lg border px-3 py-2.5 text-left transition-colors disabled:opacity-50",
                  preset === item.id
                    ? "border-azure-400/30 bg-azure-500/[0.08]"
                    : "border-white/[0.07] bg-white/[0.018] hover:border-white/[0.12]",
                )}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="text-[11.5px] font-semibold text-mist-200">
                    {item.label}
                  </span>
                  {preset === item.id ? <Pill tone="info">Aktif</Pill> : null}
                </span>
                <span className="mt-1 block text-[9.5px] leading-relaxed text-mist-500">
                  {formatTokens(item.daily)}/hari · {formatTokens(item.monthly)}/bulan
                </span>
                <span className="mt-0.5 block text-[9px] leading-relaxed text-mist-600">
                  {item.description}
                </span>
              </button>
            ))}
          </div>

          <div className="divide-y divide-white/[0.055]">
            <SettingsRow
              title="Budget harian"
              description="Batas token input + output per hari (UTC)."
            >
              <input
                type="number"
                min={1_000}
                max={5_000_000}
                step={1_000}
                value={daily}
                onChange={(event) => setDaily(Number(event.target.value))}
                disabled={!editable}
                className="field h-9 w-full py-0 text-[12.5px] tabular-nums sm:w-[160px]"
                aria-label="Budget token harian"
              />
            </SettingsRow>
            <SettingsRow
              title="Budget bulanan"
              description="Batas token input + output per bulan (UTC)."
            >
              <input
                type="number"
                min={1_000}
                max={50_000_000}
                step={10_000}
                value={monthly}
                onChange={(event) => setMonthly(Number(event.target.value))}
                disabled={!editable}
                className="field h-9 w-full py-0 text-[12.5px] tabular-nums sm:w-[160px]"
                aria-label="Budget token bulanan"
              />
            </SettingsRow>
          </div>

          {!valid ? (
            <p className="text-[10px] text-red-300">
              Budget harian 1.000–5.000.000, bulanan 1.000–50.000.000, dan
              harian tidak boleh lebih besar dari bulanan.
            </p>
          ) : null}
        </div>
      </SettingsSection>

      <SettingsSection
        title="Kategori token"
        description="Kategori dipilih otomatis secara lokal tanpa memanggil model, atau bisa dikunci dari composer."
        icon={<Gauge size={15} />}
      >
        <div className="space-y-3">
          {usage?.categories.map((item) => {
            const category = item.key as TokenCategoryChoice;
            const label = TOKEN_CATEGORY_LABELS[category] ?? item.key;
            const percent = Math.min(100, (item.tokens / categoryMax) * 100);
            return (
              <div key={item.key}>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[11px] font-medium text-mist-300">
                    {label}
                  </span>
                  <span className="text-[10px] tabular-nums text-mist-500">
                    {formatTokens(item.tokens)} token · {item.requests} request
                  </span>
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/[0.055]">
                  <div
                    className="h-full rounded-full bg-emerald-400/70"
                    style={{ width: `${percent}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-4 overflow-hidden rounded-lg border border-white/[0.06]">
          <table className="w-full text-left text-[10px]">
            <thead className="bg-white/[0.025] text-mist-500">
              <tr>
                <th className="px-2.5 py-2 font-medium">Kategori</th>
                <th className="px-2.5 py-2 font-medium">Riwayat maks</th>
                <th className="px-2.5 py-2 font-medium">Output maks</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05] text-mist-300">
              {categoryCaps.map((cap) => (
                <tr key={cap.category}>
                  <td className="px-2.5 py-1.5">
                    {TOKEN_CATEGORY_LABELS[cap.category]}
                  </td>
                  <td className="px-2.5 py-1.5 tabular-nums">
                    {formatTokens(cap.historyTokens)}
                  </td>
                  <td className="px-2.5 py-1.5 tabular-nums">
                    {formatTokens(cap.maxOutputTokens)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-[9.5px] leading-relaxed text-mist-600">
          Riwayat maks adalah batas total input (termasuk pesan baru dan teks file).
          Output maks adalah batas token yang boleh dibuat model. Preset reasoning
          yang lebih rendah selalu menang jika lebih kecil.
        </p>
      </SettingsSection>

      {usage && usage.models.length > 0 ? (
        <SettingsSection
          title="Pemakaian per model"
          description="Model paling mahal terlihat di sini. Gunakan model murah untuk tugas rutin."
          icon={<Database size={15} />}
        >
          <div className="space-y-2">
            {usage.models.slice(0, 8).map((model) => (
              <div
                key={model.key}
                className="flex items-center justify-between gap-3 rounded-md border border-white/[0.05] bg-white/[0.015] px-2.5 py-2"
              >
                <span className="min-w-0 truncate text-[10.5px] text-mist-300">
                  {model.key}
                </span>
                <span className="shrink-0 text-[9.5px] tabular-nums text-mist-500">
                  {formatTokens(model.tokens)} token · {model.requests} request
                </span>
              </div>
            ))}
          </div>
        </SettingsSection>
      ) : null}
    </SettingsStack>
  );
}
