import { useMemo, useState } from "react";
import {
  AlertCircle,
  Check,
  Copy,
  FileText,
  Gauge,
  RefreshCcw,
  RotateCw,
  Sparkles,
} from "lucide-react";
import { clsx } from "clsx";
import type { Message, ProviderModel } from "../../../shared/types";
import { AktoMark } from "../ui/AktoLogo";
import { Markdown } from "./Markdown";
import { Spinner } from "../ui/Loading";
import { formatBytes } from "../../lib/attachments";

function formatTime(value: string): string {
  return new Intl.DateTimeFormat(undefined, {
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(value));
}

function formatTokens(value: number | undefined): string | null {
  if (!value) return null;
  return `${value.toLocaleString()} tokens`;
}

function CopyMessageButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="inline-flex items-center gap-1.5 rounded-md px-1.5 py-1 text-[10.5px] font-medium text-mist-500 transition-colors hover:bg-white/[0.05] hover:text-mist-200"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1600);
        } catch {
          setCopied(false);
        }
      }}
      aria-label={copied ? "Message copied" : "Copy message"}
    >
      {copied ? (
        <Check size={12} className="text-emerald-400" />
      ) : (
        <Copy size={12} />
      )}
      {copied ? "Copied" : "Copy"}
    </button>
  );
}

function StreamingIndicator() {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.06] bg-white/[0.025] px-2 py-1 text-[10px] font-medium text-mist-400">
      <span className="flex items-center gap-0.5">
        {[0, 1, 2].map((dot) => (
          <span
            key={dot}
            className="h-1 w-1 animate-pulse-soft rounded-full bg-azure-400"
            style={{ animationDelay: `${dot * 140}ms` }}
          />
        ))}
      </span>
      Generating
    </span>
  );
}

export function AssistantMessage({
  message,
  isStreaming,
  canRegenerate,
  model,
  onRegenerate,
  onRetry,
}: {
  message: Message;
  isStreaming: boolean;
  canRegenerate: boolean;
  model: ProviderModel | null;
  onRegenerate: (id: string) => void;
  onRetry: (id: string) => void;
}) {
  const metadata = (message.providerMetadata ?? {}) as {
    reasoningPreset?: string;
    reasoningApplied?: boolean;
    reasoningNote?: string;
  };
  const hasError = message.status === "failed" || message.status === "interrupted";
  const tokenLabel = formatTokens(message.usage?.totalTokens);
  const showPendingEmpty = message.status === "pending" && !message.content;

  return (
    <article className="group/message flex gap-3 animate-fade-up" aria-label="AKTO response">
      <div className="mt-0.5 shrink-0">
        <AktoMark size={24} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="mb-1.5 flex items-center gap-2">
          <span className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-mist-300">
            AKTO
          </span>
          <span className="text-[10px] text-mist-600">
            {formatTime(message.createdAt)}
          </span>
          {isStreaming ? <StreamingIndicator /> : null}
        </div>

        {showPendingEmpty ? (
          <div className="space-y-2 py-1.5" role="status" aria-label="Generating response">
            <div className="h-2.5 w-[72%] animate-shimmer rounded bg-[linear-gradient(90deg,rgba(255,255,255,.035)_25%,rgba(255,255,255,.07)_37%,rgba(255,255,255,.035)_63%)] bg-[length:400%_100%]" />
            <div className="h-2.5 w-[54%] animate-shimmer rounded bg-[linear-gradient(90deg,rgba(255,255,255,.035)_25%,rgba(255,255,255,.07)_37%,rgba(255,255,255,.035)_63%)] bg-[length:400%_100%]" />
          </div>
        ) : (
          <div
            className={clsx(
              hasError && "rounded-lg border border-red-400/10 bg-red-500/[0.025] p-3",
            )}
          >
            {message.content ? <Markdown content={message.content} /> : null}
            {isStreaming && message.content ? (
              <span className="ml-0.5 inline-block h-[1.05em] w-[2px] translate-y-[3px] animate-pulse-soft bg-azure-300 align-baseline" />
            ) : null}
            {hasError ? (
              <div
                className={clsx(
                  "flex items-start gap-2.5",
                  message.content && "mt-3 border-t border-red-400/10 pt-3",
                )}
                role="alert"
              >
                <AlertCircle size={14} className="mt-0.5 shrink-0 text-red-400" />
                <div className="min-w-0 flex-1">
                  <p className="text-[11.5px] font-medium text-red-300">
                    {message.status === "interrupted"
                      ? "Response interrupted"
                      : "Response failed"}
                  </p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-mist-400">
                    {message.errorMessage ||
                      (message.status === "interrupted"
                        ? "This response did not finish."
                        : "The provider request did not complete.")}
                  </p>
                </div>
                {canRegenerate ? (
                  <button
                    type="button"
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-white/[0.09] bg-white/[0.035] px-2 py-1.5 text-[10.5px] font-medium text-mist-200 transition-colors hover:bg-white/[0.06]"
                    onClick={() => onRetry(message.id)}
                  >
                    <RotateCw size={11} />
                    Retry
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
        )}

        {!isStreaming && message.status !== "pending" ? (
          <div className="mt-2 flex min-h-[24px] flex-wrap items-center gap-x-2 gap-y-1">
            <CopyMessageButton text={message.content} />
            {canRegenerate && !hasError ? (
              <button
                type="button"
                className="inline-flex items-center gap-1.5 rounded-md px-1.5 py-1 text-[10.5px] font-medium text-mist-500 transition-colors hover:bg-white/[0.05] hover:text-mist-200"
                onClick={() => onRegenerate(message.id)}
              >
                <RefreshCcw size={11} />
                Regenerate
              </button>
            ) : null}
            {metadata.reasoningApplied && metadata.reasoningPreset ? (
              <span
                className="inline-flex items-center gap-1 rounded border border-azure-400/10 bg-azure-500/[0.045] px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-[0.06em] text-azure-300/90"
                title="Reasoning parameter applied by the provider adapter"
              >
                <Gauge size={9} />
                {metadata.reasoningPreset} reasoning
              </span>
            ) : null}
            {model ? (
              <span className="max-w-[220px] truncate text-[9.5px] text-mist-600" title={model.id}>
                {model.name}
              </span>
            ) : null}
            {tokenLabel ? (
              <span className="text-[9.5px] text-mist-600">{tokenLabel}</span>
            ) : null}
          </div>
        ) : null}
      </div>
    </article>
  );
}

export function UserMessage({ message }: { message: Message }) {
  const [copied, setCopied] = useState(false);
  const attachments = message.attachments ?? [];
  return (
    <article className="group/user flex justify-end animate-fade-up" aria-label="Your message">
      <div className="flex max-w-[85%] flex-col items-end sm:max-w-[78%]">
        <div className="rounded-2xl rounded-br-md border border-azure-500/[0.13] bg-[#111b2d] px-4 py-3 shadow-[inset_0_1px_0_rgba(255,255,255,.025)]">
          {attachments.length > 0 ? (
            <div className="mb-2 flex flex-wrap justify-end gap-2">
              {attachments.map((item) =>
                item.kind === "image" && item.dataUrl ? (
                  <span
                    key={item.id}
                    className="block overflow-hidden rounded-lg border border-white/[0.08]"
                    title={item.name}
                  >
                    <img
                      src={item.dataUrl}
                      alt={item.name}
                      className="h-28 w-28 object-cover"
                    />
                  </span>
                ) : (
                  <span
                    key={item.id}
                    className="flex max-w-[220px] items-center gap-2 rounded-lg border border-white/[0.08] bg-white/[0.03] px-2 py-1.5"
                    title={item.name}
                  >
                    <FileText size={13} className="shrink-0 text-mist-400" />
                    <span className="min-w-0">
                      <span className="block truncate text-[10.5px] font-medium text-mist-200">
                        {item.name}
                      </span>
                      <span className="block text-[9px] text-mist-600">
                        {formatBytes(item.size)}
                      </span>
                    </span>
                  </span>
                ),
              )}
            </div>
          ) : null}
          {message.content ? (
            <p className="whitespace-pre-wrap break-words text-[13.5px] leading-[1.7] text-mist-100">
              {message.content}
            </p>
          ) : null}
        </div>
        <div className="mt-1.5 flex items-center gap-1 opacity-100 transition-opacity sm:opacity-0 sm:group-hover/user:opacity-100 sm:group-focus-within/user:opacity-100">
          <span className="mr-1 text-[9.5px] text-mist-600">
            {formatTime(message.createdAt)}
          </span>
          <button
            type="button"
            className="inline-flex items-center gap-1.5 rounded-md px-1.5 py-1 text-[10.5px] font-medium text-mist-500 transition-colors hover:bg-white/[0.05] hover:text-mist-200"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(message.content);
                setCopied(true);
                window.setTimeout(() => setCopied(false), 1600);
              } catch {
                setCopied(false);
              }
            }}
            aria-label={copied ? "Message copied" : "Copy message"}
          >
            {copied ? (
              <Check size={12} className="text-emerald-400" />
            ) : (
              <Copy size={12} />
            )}
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
      </div>
    </article>
  );
}

export function MessageList({
  messages,
  streamingId,
  models,
  onRegenerate,
  onRetry,
  hasOlder,
  loadingOlder,
  onLoadOlder,
}: {
  messages: Message[];
  streamingId: string | null;
  models: ProviderModel[];
  onRegenerate: (id: string) => void;
  onRetry: (id: string) => void;
  hasOlder: boolean;
  loadingOlder: boolean;
  onLoadOlder: () => void;
}) {
  const lastAssistantId = useMemo(() => {
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      if (messages[index].role === "assistant") return messages[index].id;
    }
    return null;
  }, [messages]);

  return (
    <div className="space-y-7">
      {hasOlder ? (
        <div className="flex justify-center pb-1">
          <button
            type="button"
            className="inline-flex items-center gap-2 rounded-full border border-white/[0.08] bg-white/[0.025] px-3 py-1.5 text-[10.5px] font-medium text-mist-400 transition-colors hover:bg-white/[0.05] hover:text-mist-200"
            onClick={onLoadOlder}
            disabled={loadingOlder}
          >
            {loadingOlder ? (
              <Spinner size={11} />
            ) : (
              <Sparkles size={11} className="text-mist-500" />
            )}
            Load earlier messages
          </button>
        </div>
      ) : null}

      {messages.map((message) =>
        message.role === "user" ? (
          <UserMessage key={message.id} message={message} />
        ) : message.role === "assistant" ? (
          <AssistantMessage
            key={message.id}
            message={message}
            isStreaming={streamingId === message.id}
            canRegenerate={
              message.id === lastAssistantId && streamingId === null
            }
            model={
              models.find(
                (model) =>
                  model.id === message.modelId &&
                  model.providerId === message.providerId,
              ) ?? null
            }
            onRegenerate={onRegenerate}
            onRetry={onRetry}
          />
        ) : null,
      )}
    </div>
  );
}
