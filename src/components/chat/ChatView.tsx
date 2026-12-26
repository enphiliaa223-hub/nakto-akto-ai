import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  AlertCircle,
  ArrowDown,
  Lock,
  Menu,
  RefreshCw,
  Settings,
} from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import type {
  MessageAttachment,
  ReasoningPreset,
  TokenCategoryChoice,
} from "../../../shared/types";
import { useAuth } from "../../context/AuthContext";
import { useToast } from "../../context/ToastContext";
import {
  useConversation,
  useConversationList,
  useModelCatalog,
  usePreferences,
  useProviders,
  useSavePreferences,
  useUpdateConversationSelection,
} from "../../hooks/queries";
import { useChatSession } from "../../hooks/useChatSession";
import { useShell } from "../layout/ShellContext";
import { apiRequest } from "../../lib/api";
import { friendlyError } from "../../lib/errors";
import {
  chooseInitialSelection,
  findModel,
} from "../../lib/models";
import { Composer } from "./Composer";
import { EmptyState } from "./EmptyState";
import { MessageList } from "./MessageList";
import { ModelSelector } from "./ModelSelector";
import { TemplatePicker } from "./TemplatePicker";
import { imageBytes, prepareAttachment } from "../../lib/attachments";
import { ReasoningSelector } from "./ReasoningSelector";
import { Spinner } from "../ui/Loading";
import { clsx } from "clsx";

const TOKEN_CATEGORY_STORAGE_KEY = "akto-token-category";
const TOKEN_CATEGORY_CHOICES: TokenCategoryChoice[] = [
  "auto",
  "chat",
  "code",
  "analysis",
  "document",
  "image",
];

function initialTokenCategory(): TokenCategoryChoice {
  try {
    const stored = window.localStorage.getItem(TOKEN_CATEGORY_STORAGE_KEY);
    if (stored && TOKEN_CATEGORY_CHOICES.includes(stored as TokenCategoryChoice)) {
      return stored as TokenCategoryChoice;
    }
  } catch {
    // Storage can be blocked in private browsing. Auto is always safe.
  }
  return "auto";
}

export function ChatView() {
  const [searchParams, setSearchParams] = useSearchParams();
  const conversationId = searchParams.get("c");
  const navigate = useNavigate();
  const shell = useShell();
  const auth = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();

  const providersQuery = useProviders();
  const preferencesQuery = usePreferences();
  const modelCatalog = useModelCatalog(providersQuery.data);
  const conversationQuery = useConversation(conversationId);
  const conversationList = useConversationList("");
  const savePreferences = useSavePreferences();
  const updateSelection = useUpdateConversationSelection();

  const providers = useMemo(
    () => providersQuery.data ?? [],
    [providersQuery.data],
  );
  const models = useMemo(
    () => modelCatalog.data?.models ?? [],
    [modelCatalog.data],
  );
  const errors = modelCatalog.data?.errors ?? {};

  const [providerId, setProviderId] = useState<string | null>(null);
  const [modelId, setModelId] = useState<string | null>(null);
  const [reasoningPreset, setReasoningPreset] = useState<ReasoningPreset>("high");
  const [tokenCategory, setTokenCategory] =
    useState<TokenCategoryChoice>(initialTokenCategory);
  const [draft, setDraft] = useState("");
  const [attachments, setAttachments] = useState<MessageAttachment[]>([]);
  const [preparingFiles, setPreparingFiles] = useState(false);
  const [refreshingModels, setRefreshingModels] = useState(false);
  const [showJump, setShowJump] = useState(false);
  const [stickToBottom, setStickToBottom] = useState(true);
  const [templatesOpen, setTemplatesOpen] = useState(false);

  const composerRef = useRef<HTMLTextAreaElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const newChatInitRef = useRef(false);
  const conversationInitRef = useRef<string | null>(null);
  const preferencesInitRef = useRef(false);
  const previousConversationRef = useRef<string | null>(conversationId);
  const wasStreamingRef = useRef(false);

  const selectedProvider =
    providers.find((provider) => provider.id === providerId) ?? null;
  const selectedModel = findModel(models, providerId, modelId);
  const hasImageAttachments = attachments.some((item) => item.kind === "image");
  const visionBlocked =
    hasImageAttachments &&
    Boolean(selectedModel) &&
    selectedModel?.source === "remote" &&
    selectedModel?.providerType !== "openai-compatible" &&
    !selectedModel?.capabilities.vision;
  const visionUncertain =
    hasImageAttachments &&
    Boolean(selectedModel) &&
    !visionBlocked &&
    !selectedModel?.capabilities.vision;

  const conversations = conversationList.data?.pages.flat() ?? [];
  const conversationFromList = conversations.find(
    (conversation) => conversation.id === conversationId,
  );
  const activeConversation = conversationQuery.data ?? conversationFromList ?? null;
  const title = conversationId
    ? activeConversation?.title ?? "Conversation"
    : "New conversation";

  const chat = useChatSession({
    conversationId,
    providerId,
    modelId,
    reasoningPreset,
    tokenCategory,
    onConversationCreated: (id) => {
      setSearchParams({ c: id }, { replace: true });
      void queryClient.invalidateQueries({ queryKey: ["conversation", id] });
    },
    onError: (errorTitle, description) => {
      toast.error(errorTitle, description);
    },
  });

  useEffect(() => {
    if (!preferencesQuery.data || preferencesInitRef.current) return;
    preferencesInitRef.current = true;
    setReasoningPreset(preferencesQuery.data.reasoningPreset);
  }, [preferencesQuery.data]);

  useEffect(() => {
    if (!providersQuery.isSuccess) return;

    if (conversationId) {
      if (!conversationQuery.data) return;
      if (conversationInitRef.current === conversationId) return;
      conversationInitRef.current = conversationId;
      newChatInitRef.current = true;
      const conversation = conversationQuery.data;
      if (conversation.providerId) {
        setProviderId(conversation.providerId);
        setModelId(conversation.modelId);
      } else {
        const selection = chooseInitialSelection(
          providers,
          models,
          preferencesQuery.data?.defaultProviderId,
          preferencesQuery.data?.defaultModelId,
        );
        setProviderId(selection.providerId);
        setModelId(selection.modelId);
      }
      return;
    }

    if (!preferencesQuery.isSuccess) return;
    if (!newChatInitRef.current) {
      const selection = chooseInitialSelection(
        providers,
        models,
        preferencesQuery.data.defaultProviderId,
        preferencesQuery.data.defaultModelId,
      );
      setProviderId(selection.providerId);
      setModelId(selection.modelId);
      newChatInitRef.current = true;
      return;
    }

    if (providerId && !modelId && models.length > 0) {
      const firstModel = models.find((model) => model.providerId === providerId);
      if (firstModel) setModelId(firstModel.id);
    }
  }, [
    conversationId,
    conversationQuery.data,
    models,
    modelId,
    preferencesQuery.data,
    preferencesQuery.isSuccess,
    providerId,
    providers,
    providersQuery.isSuccess,
  ]);

  useEffect(() => {
    if (previousConversationRef.current !== conversationId) {
      previousConversationRef.current = conversationId;
      newChatInitRef.current = false;
      conversationInitRef.current = null;
      setStickToBottom(true);
      setShowJump(false);
      setDraft("");
      window.setTimeout(() => {
        const element = scrollRef.current;
        if (element) element.scrollTop = element.scrollHeight;
      }, 60);
    }
  }, [conversationId]);

  const resetForNewChat = chat.resetForNewChat;
  useEffect(() => {
    const handleNewChat = () => {
      newChatInitRef.current = false;
      conversationInitRef.current = null;
      setDraft("");
      resetForNewChat();
      const selection = chooseInitialSelection(
        providers,
        models,
        preferencesQuery.data?.defaultProviderId,
        preferencesQuery.data?.defaultModelId,
      );
      setProviderId(selection.providerId);
      setModelId(selection.modelId);
      newChatInitRef.current = true;
    };
    window.addEventListener("akto:new-chat", handleNewChat);
    return () => window.removeEventListener("akto:new-chat", handleNewChat);
  }, [models, preferencesQuery.data, providers, resetForNewChat]);

  useEffect(() => {
    if (!stickToBottom) return;
    const element = scrollRef.current;
    if (!element) return;
    element.scrollTop = element.scrollHeight;
    setShowJump(false);
  }, [chat.messages, chat.streamingId, stickToBottom]);

  useEffect(() => {
    if (chat.isStreaming) {
      wasStreamingRef.current = true;
      return;
    }
    if (wasStreamingRef.current && conversationId) {
      wasStreamingRef.current = false;
      void queryClient.invalidateQueries({
        queryKey: ["conversation", conversationId],
      });
      void queryClient.invalidateQueries({
        queryKey: ["conversations"],
      });
    }
  }, [chat.isStreaming, conversationId, queryClient]);

  const selectModel = (nextProviderId: string, nextModelId: string) => {
    setProviderId(nextProviderId);
    setModelId(nextModelId);
    if (!conversationId) return;
    updateSelection.mutate(
      { id: conversationId, providerId: nextProviderId, modelId: nextModelId },
      {
        onError: (error) => {
          toast.error("Could not save model choice", friendlyError(error));
        },
      },
    );
  };

  const changeReasoning = (preset: ReasoningPreset) => {
    setReasoningPreset(preset);
    savePreferences.mutate(
      { reasoningPreset: preset },
      {
        onError: (error) => {
          toast.error("Could not save reasoning preset", friendlyError(error));
        },
      },
    );
  };

  const changeTokenCategory = (next: TokenCategoryChoice) => {
    setTokenCategory(next);
    try {
      window.localStorage.setItem(TOKEN_CATEGORY_STORAGE_KEY, next);
    } catch {
      // Non-critical preference; the in-memory value still applies.
    }
  };

  const refreshModels = async () => {
    if (refreshingModels) return;
    setRefreshingModels(true);
    const enabledProviders = providers.filter((provider) => provider.enabled);
    const results = await Promise.allSettled(
      enabledProviders.map((provider) =>
        apiRequest(`/providers/${provider.id}/models?refresh=1`),
      ),
    );
    await queryClient.invalidateQueries({ queryKey: ["models"] });
    await queryClient.invalidateQueries({ queryKey: ["providers"] });
    setRefreshingModels(false);
    const failures = results.filter((result) => result.status === "rejected").length;
    if (failures > 0) {
      toast.error(
        "Some model catalogs could not refresh",
        `${failures} of ${enabledProviders.length} provider${enabledProviders.length === 1 ? "" : "s"} failed. Cached results are still available where possible.`,
      );
    } else {
      toast.success("Model catalogs refreshed");
    }
  };

  const handleFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    setPreparingFiles(true);
    try {
      const next = [...attachments];
      for (const file of Array.from(files)) {
        if (next.length >= 4) {
          toast.error("Attachment limit", "You can attach up to 4 files per message.");
          break;
        }
        const prepared = await prepareAttachment(file);
        if (
          prepared.kind === "image" &&
          imageBytes([...next, prepared]) > 1_400_000
        ) {
          toast.error(
            "Images are too large",
            "The images together are limited to about 1.5 MB. Remove one or choose a smaller photo.",
          );
          continue;
        }
        next.push(prepared);
      }
      setAttachments(next);
    } catch (error) {
      toast.error("Could not attach the file", friendlyError(error));
    } finally {
      setPreparingFiles(false);
    }
  };

  const removeAttachment = (id: string) => {
    setAttachments((current) => current.filter((item) => item.id !== id));
  };

  const handleSend = () => {
    if (!selectedModel) {
      toast.error("Select a model", "Choose an available model before sending.");
      return;
    }
    if (visionBlocked) {
      toast.error(
        "Model ini tidak bisa melihat gambar",
        "Pilih model vision (GPT-4o, Claude, Gemini, atau model OpenRouter ber-input gambar), atau hapus gambarnya.",
      );
      return;
    }
    if (!draft.trim() && attachments.length === 0) return;
    const value = draft;
    const outgoing = attachments;
    setDraft("");
    setAttachments([]);
    setStickToBottom(true);
    void chat.sendMessage(value, outgoing);
    window.setTimeout(() => composerRef.current?.focus(), 30);
  };

  const handleScroll = () => {
    const element = scrollRef.current;
    if (!element) return;
    const distance = element.scrollHeight - element.scrollTop - element.clientHeight;
    setStickToBottom(distance < 100);
    setShowJump(distance > 260);
  };

  const jumpToBottom = () => {
    const element = scrollRef.current;
    if (!element) return;
    element.scrollTo({ top: element.scrollHeight, behavior: "smooth" });
    setStickToBottom(true);
    setShowJump(false);
  };

  const usePrompt = (prompt: string) => {
    setDraft(prompt);
    window.setTimeout(() => composerRef.current?.focus(), 30);
  };

  const dataLoading =
    providersQuery.isLoading ||
    preferencesQuery.isLoading ||
    (providers.length > 0 && modelCatalog.isLoading);

  const displayName =
    preferencesQuery.data?.displayName ||
    auth.user?.displayName ||
    "Owner";

  return (
    <div className="relative flex h-full min-w-0 flex-col bg-ink-950">
      <header className="relative z-30 shrink-0 border-b border-white/[0.06] bg-ink-950/90 backdrop-blur-xl">
        <div className="flex h-[57px] items-center gap-2 px-3 sm:px-5">
          <button
            type="button"
            className="icon-button -ml-1 md:hidden"
            onClick={shell.openSidebar}
            aria-label="Open conversation menu"
          >
            <Menu size={18} />
          </button>

          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <div className="min-w-0">
              <h1
                className="truncate font-display text-[13px] font-semibold tracking-[-0.015em] text-mist-100"
                title={title}
              >
                {title}
              </h1>
              <p className="mt-0.5 flex items-center gap-1.5 text-[9px] font-medium uppercase tracking-[0.09em] text-mist-600">
                <Lock size={8} />
                Private workspace
                {chat.isStreaming ? (
                  <>
                    <span className="h-2.5 w-px bg-white/10" />
                    <span className="flex items-center gap-1 text-azure-300/80">
                      <span className="h-1 w-1 animate-pulse-soft rounded-full bg-azure-400" />
                      Responding
                    </span>
                  </>
                ) : null}
              </p>
            </div>
          </div>

          <div className="hidden items-center gap-2 sm:flex">
            <ModelSelector
              providers={providers}
              models={models}
              selectedProviderId={providerId}
              selectedModelId={modelId}
              loading={modelCatalog.isLoading}
              errors={errors}
              onSelect={selectModel}
              onRefresh={() => void refreshModels()}
              refreshing={refreshingModels}
              disabled={chat.isStreaming}
            />
            <ReasoningSelector
              preset={reasoningPreset}
              onChange={changeReasoning}
              model={selectedModel}
              disabled={chat.isStreaming}
            />
          </div>

          <Link
            to="/settings"
            className="icon-button sm:hidden"
            aria-label="Settings"
          >
            <Settings size={17} />
          </Link>
        </div>

        <div className="flex items-center gap-2 px-3 pb-2.5 sm:hidden">
          <div className="min-w-0 flex-1">
            <ModelSelector
              providers={providers}
              models={models}
              selectedProviderId={providerId}
              selectedModelId={modelId}
              loading={modelCatalog.isLoading}
              errors={errors}
              onSelect={selectModel}
              onRefresh={() => void refreshModels()}
              refreshing={refreshingModels}
              disabled={chat.isStreaming}
            />
          </div>
          <ReasoningSelector
            preset={reasoningPreset}
            onChange={changeReasoning}
            model={selectedModel}
            disabled={chat.isStreaming}
          />
        </div>
      </header>

      <div className="relative min-h-0 flex-1">
        <div
          ref={scrollRef}
          onScroll={handleScroll}
          className="h-full overflow-y-auto overscroll-contain"
        >
          <div className="mx-auto w-full max-w-[840px] px-3 py-5 sm:px-6 sm:py-7">
            {dataLoading ? (
              <div className="flex flex-col items-center justify-center gap-3 py-24">
                <Spinner size={18} className="text-azure-400" />
                <p className="text-[11.5px] text-mist-500">Preparing your workspace…</p>
              </div>
            ) : chat.loadError ? (
              <div className="mx-auto mt-10 max-w-md rounded-xl border border-red-400/10 bg-red-500/[0.025] p-5 text-center">
                <AlertCircle size={20} className="mx-auto text-red-400" />
                <p className="mt-3 text-[13px] font-medium text-mist-100">
                  Could not load this conversation
                </p>
                <p className="mt-1.5 text-[11.5px] leading-relaxed text-mist-500">
                  {chat.loadError}
                </p>
                <button
                  type="button"
                  className="btn-secondary mt-4"
                  onClick={() => void chat.reloadMessages()}
                >
                  <RefreshCw size={13} />
                  Try again
                </button>
              </div>
            ) : chat.isLoading ? (
              <div className="space-y-8">
                <div className="ml-auto w-3/5 space-y-2">
                  <div className="ml-auto h-12 w-full rounded-2xl skeleton" />
                </div>
                <div className="flex gap-3">
                  <div className="h-6 w-6 shrink-0 rounded-md skeleton" />
                  <div className="flex-1 space-y-2 pt-1">
                    <div className="h-2.5 w-4/5 rounded skeleton" />
                    <div className="h-2.5 w-3/5 rounded skeleton" />
                  </div>
                </div>
              </div>
            ) : chat.messages.length === 0 ? (
              conversationId ? (
                <div className="mt-16 text-center">
                  <p className="text-[13px] font-medium text-mist-300">
                    No messages in this conversation
                  </p>
                  <p className="mt-1 text-[11.5px] text-mist-500">
                    Send the first message below.
                  </p>
                </div>
              ) : (
                <EmptyState
                  displayName={displayName}
                  providers={providers}
                  selectedProvider={selectedProvider}
                  selectedModel={selectedModel}
                  onUsePrompt={usePrompt}
                  onOpenTemplates={() => setTemplatesOpen(true)}
                  onOpenSettings={() => navigate("/settings?tab=providers")}
                />
              )
            ) : (
              <MessageList
                messages={chat.messages}
                streamingId={chat.streamingId}
                models={models}
                onRegenerate={(id) => void chat.regenerate(id)}
                onRetry={(id) => void chat.retry(id)}
                hasOlder={chat.hasOlder}
                loadingOlder={chat.loadingOlder}
                onLoadOlder={() => void chat.loadOlder()}
              />
            )}
          </div>
        </div>

        {showJump && !chat.isLoading ? (
          <button
            type="button"
            onClick={jumpToBottom}
            className="absolute bottom-4 left-1/2 z-20 flex h-8 -translate-x-1/2 items-center gap-1.5 rounded-full border border-white/[0.1] bg-ink-800/95 px-3 text-[10.5px] font-medium text-mist-200 shadow-lift backdrop-blur transition-colors hover:bg-ink-750"
            aria-label="Jump to latest message"
          >
            <ArrowDown size={12} />
            Latest
          </button>
        ) : null}
      </div>

      <Composer
        ref={composerRef}
        value={draft}
        onChange={setDraft}
        onSend={handleSend}
        onStop={chat.stop}
        isStreaming={chat.isStreaming}
        selectedProvider={selectedProvider}
        selectedModel={selectedModel}
        reasoningPreset={reasoningPreset}
        reasoningNotice={chat.reasoningNotice}
        tokenCategory={tokenCategory}
        onTokenCategoryChange={changeTokenCategory}
        attachments={attachments}
        preparingFiles={preparingFiles}
        onFiles={handleFiles}
        onRemoveAttachment={removeAttachment}
        onOpenTemplates={() => setTemplatesOpen(true)}
        visionBlocked={visionBlocked}
        visionUncertain={visionUncertain}
        disabled={!selectedModel}
      />

      <TemplatePicker
        open={templatesOpen}
        onClose={() => setTemplatesOpen(false)}
        onSelect={(prompt) => {
          setDraft(prompt);
          window.setTimeout(() => composerRef.current?.focus(), 30);
        }}
        draft={draft}
      />

      {providersQuery.isError ? (
        <div
          className={clsx(
            "absolute left-1/2 top-[70px] z-40 -translate-x-1/2 rounded-lg border border-amber-400/15 bg-ink-800 px-3 py-2 text-[10.5px] text-amber-200 shadow-lift",
          )}
        >
          Provider list unavailable. Some controls are limited.
        </div>
      ) : null}
    </div>
  );
}
