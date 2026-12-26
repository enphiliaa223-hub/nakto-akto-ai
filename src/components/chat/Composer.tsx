import {
  forwardRef,
  useEffect,
  useRef,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import {
  ArrowUp,
  BookOpen,
  CornerDownLeft,
  FileText,
  Gauge,
  Layers,
  Loader2,
  Paperclip,
  Square,
  TriangleAlert,
  X,
} from "lucide-react";
import { clsx } from "clsx";
import type {
  MessageAttachment,
  ProviderModel,
  ProviderSummary,
  ReasoningPreset,
  TokenCategoryChoice,
} from "../../../shared/types";
import { providerAccent, providerMonogram } from "../../lib/models";
import { ATTACHMENT_ACCEPT, formatBytes } from "../../lib/attachments";
import {
  TOKEN_CATEGORY_LABELS,
  TOKEN_CATEGORY_OPTIONS,
  categoryTokenBudget,
  newestInputTokens,
  resolveTokenCategory,
} from "../../lib/token-budget";

interface ComposerProps {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  onStop: () => void;
  isStreaming: boolean;
  selectedProvider: ProviderSummary | null;
  selectedModel: ProviderModel | null;
  reasoningPreset: ReasoningPreset;
  reasoningNotice: string | null;
  tokenCategory: TokenCategoryChoice;
  onTokenCategoryChange: (next: TokenCategoryChoice) => void;
  attachments: MessageAttachment[];
  preparingFiles: boolean;
  onFiles: (files: FileList | null) => void;
  onRemoveAttachment: (id: string) => void;
  onOpenTemplates: () => void;
  visionBlocked?: boolean;
  visionUncertain?: boolean;
  disabled?: boolean;
}

export const Composer = forwardRef<HTMLTextAreaElement, ComposerProps>(
  function Composer(
    {
      value,
      onChange,
      onSend,
      onStop,
      isStreaming,
      selectedProvider,
      selectedModel,
      reasoningPreset,
      reasoningNotice,
      tokenCategory,
      onTokenCategoryChange,
      attachments,
      preparingFiles,
      onFiles,
      onRemoveAttachment,
      onOpenTemplates,
      visionBlocked,
      visionUncertain,
      disabled,
    },
    forwardedRef,
  ) {
    const localRef = useRef<HTMLTextAreaElement | null>(null);
    const fileInputRef = useRef<HTMLInputElement | null>(null);
    const composingRef = useRef(false);

    useEffect(() => {
      const textarea = localRef.current;
      if (!textarea) return;
      textarea.style.height = "0px";
      const next = Math.min(textarea.scrollHeight, 216);
      textarea.style.height = `${Math.max(next, 52)}px`;
    }, [value]);

    const assignRef = (node: HTMLTextAreaElement | null) => {
      localRef.current = node;
      if (typeof forwardedRef === "function") forwardedRef(node);
      else if (forwardedRef) forwardedRef.current = node;
    };

    const effectiveCategory = resolveTokenCategory(
      tokenCategory,
      value,
      attachments,
    );
    const categoryBudget = categoryTokenBudget(
      effectiveCategory,
      reasoningPreset,
    );
    const estimatedTokens = newestInputTokens(value, attachments);
    const overCategoryBudget = estimatedTokens > categoryBudget.historyTokens;
    const canSend =
      (value.trim().length > 0 || attachments.length > 0) &&
      !isStreaming &&
      !preparingFiles &&
      !disabled &&
      !visionBlocked &&
      !overCategoryBudget &&
      Boolean(selectedModel);
    const isNearLimit = value.length > 19_200;

    const submit = () => {
      if (!canSend) return;
      onSend();
    };

    const handleSubmit = (event: FormEvent) => {
      event.preventDefault();
      submit();
    };

    const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
      if (
        event.key === "Enter" &&
        !event.shiftKey &&
        !composingRef.current &&
        !event.nativeEvent.isComposing &&
        window.matchMedia("(min-width: 640px)").matches
      ) {
        event.preventDefault();
        submit();
      }
    };

    return (
      <div className="shrink-0 bg-gradient-to-t from-ink-950 via-ink-950 to-transparent pb-[max(12px,var(--safe-bottom))] pt-3">
        <div className="mx-auto w-full max-w-[840px] px-3 sm:px-6">
          {visionBlocked ? (
            <div className="mb-2 flex items-start gap-2 rounded-lg border border-rose-400/12 bg-rose-400/[0.04] px-3 py-2 text-[10.5px] leading-relaxed text-rose-200/85">
              <TriangleAlert size={12} className="mt-0.5 shrink-0 text-rose-400/80" />
              <span>
                Model ini tidak bisa melihat gambar. Pilih model vision (GPT-4o,
                Claude, Gemini, atau model OpenRouter ber-input gambar) atau hapus
                gambarnya dulu.
              </span>
            </div>
          ) : visionUncertain ? (
            <div className="mb-2 flex items-start gap-2 rounded-lg border border-amber-400/10 bg-amber-400/[0.035] px-3 py-2 text-[10.5px] leading-relaxed text-amber-200/80">
              <TriangleAlert size={12} className="mt-0.5 shrink-0 text-amber-400/80" />
              <span>
                Gateway ini tidak memberi tahu apakah modelnya mendukung gambar.
                Kalau balasannya “tidak bisa melihat gambar”, ganti ke model vision.
              </span>
            </div>
          ) : null}

          {reasoningNotice ? (
            <div className="mb-2 flex items-start gap-2 rounded-lg border border-amber-400/10 bg-amber-400/[0.035] px-3 py-2 text-[10.5px] leading-relaxed text-amber-200/80">
              <TriangleAlert size={12} className="mt-0.5 shrink-0 text-amber-400/80" />
              <span>{reasoningNotice}</span>
            </div>
          ) : null}

          {overCategoryBudget ? (
            <div className="mb-2 flex items-start gap-2 rounded-lg border border-red-400/12 bg-red-400/[0.04] px-3 py-2 text-[10.5px] leading-relaxed text-red-200/85">
              <TriangleAlert size={12} className="mt-0.5 shrink-0 text-red-400/80" />
              <span>
                Pesan + lampiran ≈{estimatedTokens.toLocaleString("id-ID")} token,
                sedangkan batas kategori {TOKEN_CATEGORY_LABELS[effectiveCategory]}{" "}
                ≈{categoryBudget.historyTokens.toLocaleString("id-ID")} token.
                Pilih kategori yang lebih besar atau perkecil lampiran/pesan.
              </span>
            </div>
          ) : null}

          <form
            onSubmit={handleSubmit}
            className={clsx(
              "relative rounded-2xl border border-white/[0.1] bg-ink-800/95 shadow-[0_18px_60px_-24px_rgba(0,0,0,.9),inset_0_1px_0_rgba(255,255,255,.035)] transition-colors focus-within:border-white/[0.16]",
              disabled && "opacity-70",
            )}
          >
            <label htmlFor="composer-input" className="sr-only">
              Message AKTO AI
            </label>

            {attachments.length > 0 ? (
              <div className="flex flex-wrap gap-2 px-3 pt-3 sm:px-4">
                {attachments.map((item) => (
                  <div
                    key={item.id}
                    className="flex max-w-[240px] items-center gap-2 rounded-lg border border-white/[0.09] bg-white/[0.03] py-1 pl-1 pr-1.5"
                  >
                    {item.kind === "image" && item.dataUrl ? (
                      <img
                        src={item.dataUrl}
                        alt=""
                        className="h-8 w-8 shrink-0 rounded object-cover"
                      />
                    ) : (
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded bg-white/[0.05] text-mist-400">
                        <FileText size={14} />
                      </span>
                    )}
                    <span className="min-w-0">
                      <span className="block truncate text-[10.5px] font-medium text-mist-200">
                        {item.name}
                      </span>
                      <span className="block text-[9px] text-mist-600">
                        {formatBytes(item.size)}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => onRemoveAttachment(item.id)}
                      className="ml-1 flex h-5 w-5 shrink-0 items-center justify-center rounded text-mist-500 transition-colors hover:bg-white/[0.07] hover:text-mist-200"
                      aria-label={`Remove ${item.name}`}
                    >
                      <X size={11} />
                    </button>
                  </div>
                ))}
              </div>
            ) : null}

            <textarea
              ref={assignRef}
              id="composer-input"
              value={value}
              onChange={(event) => onChange(event.target.value.slice(0, 24_000))}
              onKeyDown={handleKeyDown}
              onCompositionStart={() => {
                composingRef.current = true;
              }}
              onCompositionEnd={() => {
                composingRef.current = false;
              }}
              rows={1}
              placeholder={
                selectedModel
                  ? `Message ${selectedModel.name}…`
                  : "Choose a provider and model to begin…"
              }
              className="block max-h-[216px] min-h-[52px] w-full resize-none bg-transparent px-4 pb-1 pt-3.5 text-[13.5px] leading-[1.65] text-mist-100 outline-none placeholder:text-mist-500/80 sm:px-5"
              aria-describedby="composer-hint"
            />

            <div className="flex items-center justify-between gap-3 px-2.5 pb-2.5 pt-1 sm:px-3">
              <div className="flex min-w-0 items-center gap-2 pl-1">
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept={ATTACHMENT_ACCEPT}
                  className="hidden"
                  onChange={(event) => {
                    onFiles(event.target.files);
                    event.target.value = "";
                  }}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={
                    Boolean(disabled) ||
                    isStreaming ||
                    preparingFiles ||
                    attachments.length >= 4
                  }
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-mist-500 transition-colors hover:bg-white/[0.06] hover:text-mist-200 disabled:opacity-40"
                  aria-label="Attach a photo or text file"
                  title="Attach a photo or text file (max 4)"
                >
                  {preparingFiles ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : (
                    <Paperclip size={14} />
                  )}
                </button>
                <button
                  type="button"
                  onClick={onOpenTemplates}
                  disabled={Boolean(disabled) || isStreaming}
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-mist-500 transition-colors hover:bg-white/[0.06] hover:text-mist-200 disabled:opacity-40"
                  aria-label="Open prompt templates (no tokens)"
                  title="Template prompt — tidak memakai token sampai dikirim"
                >
                  <BookOpen size={14} />
                </button>
                {selectedProvider ? (
                  <span
                    className={clsx(
                      "flex h-[19px] min-w-[19px] shrink-0 items-center justify-center rounded border px-1 text-[6.5px] font-bold",
                      providerAccent(selectedProvider.type),
                    )}
                    title={selectedProvider.name}
                  >
                    {providerMonogram(selectedProvider.type)}
                  </span>
                ) : null}
                <span className="max-w-[150px] truncate text-[9.5px] text-mist-500 sm:max-w-[220px]">
                  {selectedModel?.name ?? "No model selected"}
                </span>
                <label
                  className="hidden items-center gap-1 rounded border border-white/[0.06] bg-white/[0.025] px-1.5 py-0.5 text-[8.5px] font-bold tracking-[0.06em] text-mist-400 sm:flex"
                  title={`Kategori token. Auto memilih kategori secara lokal tanpa memanggil model. Batas riwayat ${categoryBudget.historyTokens.toLocaleString("id-ID")} token, output ${categoryBudget.maxOutputTokens.toLocaleString("id-ID")} token.`}
                >
                  <Layers size={9} />
                  <select
                    value={tokenCategory}
                    onChange={(event) =>
                      onTokenCategoryChange(
                        event.target.value as TokenCategoryChoice,
                      )
                    }
                    disabled={Boolean(disabled) || isStreaming}
                    className="max-w-[92px] appearance-none bg-transparent text-[8.5px] font-bold tracking-[0.06em] text-mist-400 outline-none disabled:opacity-50"
                    aria-label="Kategori token"
                  >
                    {TOKEN_CATEGORY_OPTIONS.map((option) => (
                      <option
                        key={option.value}
                        value={option.value}
                        title={option.description}
                      >
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>
                <span className="hidden items-center gap-1 rounded border border-white/[0.06] bg-white/[0.025] px-1.5 py-0.5 text-[8.5px] font-bold tracking-[0.06em] text-mist-400 sm:flex">
                  <Gauge size={9} />
                  {reasoningPreset.toUpperCase()}
                </span>
                {isNearLimit ? (
                  <span className="text-[9px] text-amber-400">
                    {value.length.toLocaleString()} / 24,000
                  </span>
                ) : null}
                <span
                  className="hidden text-[9px] text-mist-600 sm:inline"
                  title={`Perkiraan token pesan + lampiran (lokal, tanpa memanggil model). Kategori ${TOKEN_CATEGORY_LABELS[effectiveCategory]}, batas input ${categoryBudget.historyTokens.toLocaleString("id-ID")}, output ${categoryBudget.maxOutputTokens.toLocaleString("id-ID")}.`}
                >
                  ≈{estimatedTokens.toLocaleString("id-ID")} tok ·{" "}
                  {TOKEN_CATEGORY_LABELS[effectiveCategory]}
                </span>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                {isStreaming ? (
                  <button
                    type="button"
                    onClick={onStop}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.12] bg-white/[0.06] px-2.5 text-[11px] font-medium text-mist-100 transition-colors hover:bg-white/[0.09]"
                    aria-label="Stop generating"
                  >
                    <Square size={10} fill="currentColor" />
                    Stop
                  </button>
                ) : (
                  <>
                    <span className="hidden items-center gap-1 pr-1 text-[9px] text-mist-600 md:flex">
                      <CornerDownLeft size={10} />
                      Enter
                    </span>
                    <button
                      type="submit"
                      disabled={!canSend}
                      className={clsx(
                        "flex h-8 w-8 items-center justify-center rounded-lg transition-all duration-150",
                        canSend
                          ? "bg-azure-500 text-white shadow-[0_4px_14px_-4px_rgba(77,130,255,.8)] hover:bg-azure-400 active:translate-y-px"
                          : "bg-white/[0.055] text-mist-600",
                      )}
                      aria-label="Send message"
                    >
                      <ArrowUp size={15} strokeWidth={2.4} />
                    </button>
                  </>
                )}
              </div>
            </div>
          </form>

          <div
            id="composer-hint"
            className="mt-2 flex items-center justify-between px-1 text-[9px] text-mist-600"
          >
            <span className="hidden sm:inline">
              Shift + Enter for a new line. Responses can be inaccurate.
            </span>
            <span className="sm:hidden">AKTO AI can make mistakes. Verify important information.</span>
            <span className="hidden items-center gap-1 sm:flex">
              <span className="h-1 w-1 rounded-full bg-emerald-400/70" />
              Private workspace
            </span>
          </div>
        </div>
      </div>
    );
  },
);
