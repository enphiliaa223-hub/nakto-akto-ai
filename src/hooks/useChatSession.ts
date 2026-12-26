import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type {
  ChatStreamEvent,
  Message,
  MessageAttachment,
  ReasoningPreset,
  TokenCategoryChoice,
} from "../../shared/types";
import { streamChat } from "../lib/api";
import { createConversation, loadMessages } from "../lib/db";
import { friendlyError } from "../lib/errors";
import { useMessages } from "./queries";

interface UseChatSessionOptions {
  conversationId: string | null;
  providerId: string | null;
  modelId: string | null;
  reasoningPreset: ReasoningPreset;
  tokenCategory: TokenCategoryChoice;
  onConversationCreated: (id: string) => void;
  onError: (title: string, description?: string) => void;
}

function nowIso(): string {
  return new Date().toISOString();
}

function makeTempId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}

export function useChatSession({
  conversationId,
  providerId,
  modelId,
  reasoningPreset,
  tokenCategory,
  onConversationCreated,
  onError,
}: UseChatSessionOptions) {
  const queryClient = useQueryClient();
  const [messages, setMessages] = useState<Message[]>([]);
  const [activeId, setActiveId] = useState<string | null>(conversationId);
  const [streamingId, setStreamingId] = useState<string | null>(null);
  const [isStreaming, setIsStreaming] = useState(false);
  const [reasoningNotice, setReasoningNotice] = useState<string | null>(null);
  const [hasOlder, setHasOlder] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const loadedKeyRef = useRef<string | null>(null);
  const messagesRef = useRef<Message[]>([]);
  const streamingRef = useRef(false);

  const query = useMessages(conversationId);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    if (!conversationId) {
      loadedKeyRef.current = null;
      setActiveId(null);
      setMessages([]);
      setHasOlder(false);
      setStreamingId(null);
      return;
    }
    if (conversationId !== activeId) {
      setActiveId(conversationId);
      setMessages([]);
      setHasOlder(false);
      setStreamingId(null);
    }
  }, [conversationId, activeId]);

  useEffect(() => {
    if (!conversationId || !query.data) return;
    if (loadedKeyRef.current === conversationId) return;
    loadedKeyRef.current = conversationId;
    setMessages(query.data);
    setHasOlder(query.data.length === 100);
  }, [conversationId, query.data]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (streamingRef.current && activeId && activeId !== conversationId) {
      abortRef.current?.abort();
    }
  }, [activeId, conversationId]);

  const ensureConversation = useCallback(async (): Promise<string> => {
    if (activeId) return activeId;
    if (!providerId || !modelId) {
      throw new Error("Select a provider and model before sending a message.");
    }
    const conversation = await createConversation({
      providerId,
      modelId,
      title: "New conversation",
    });
    loadedKeyRef.current = conversation.id;
    setActiveId(conversation.id);
    onConversationCreated(conversation.id);
    void queryClient.invalidateQueries({ queryKey: ["conversations"] });
    return conversation.id;
  }, [activeId, modelId, onConversationCreated, providerId, queryClient]);

  const updateAssistant = useCallback(
    (id: string, updater: (message: Message) => Message) => {
      setMessages((current) =>
        current.map((message) => (message.id === id ? updater(message) : message)),
      );
    },
    [],
  );

  const applyEvent = useCallback(
    (
      event: ChatStreamEvent,
      assistantId: string,
      userTempId: string | null,
    ): string => {
      if (event.type === "meta") {
        if (event.userMessage && userTempId) {
          setMessages((current) => {
            const withoutTemp = current.filter((message) => message.id !== userTempId);
            if (withoutTemp.some((message) => message.id === event.userMessage!.id)) {
              return withoutTemp;
            }
            return [...withoutTemp, event.userMessage!].sort((a, b) =>
              a.createdAt.localeCompare(b.createdAt),
            );
          });
        }
        const newAssistantId = event.assistantMessageId;
        if (newAssistantId && newAssistantId !== assistantId) {
          setMessages((current) =>
            current.map((message) =>
              message.id === assistantId
                ? { ...message, id: newAssistantId }
                : message,
            ),
          );
          setStreamingId((current) =>
            current === assistantId ? newAssistantId : current,
          );
        }
        setReasoningNotice(event.reasoning.note ?? null);
        return newAssistantId || assistantId;
      }

      if (event.type === "delta") {
        updateAssistant(assistantId, (message) => ({
          ...message,
          content: message.content + event.text,
          status: "pending",
        }));
        return assistantId;
      }

      if (event.type === "usage") {
        updateAssistant(assistantId, (message) => ({
          ...message,
          usage: event.usage,
        }));
        return assistantId;
      }

      if (event.type === "done") {
        setMessages((current) =>
          current.map((message) =>
            message.id === assistantId || message.id === event.message.id
              ? event.message
              : message,
          ),
        );
        return event.message.id;
      }

      if (event.type === "error") {
        const errorAssistantId = event.assistantMessageId || assistantId;
        updateAssistant(errorAssistantId, (message) => ({
          ...message,
          status: event.code === "aborted" ? "interrupted" : "failed",
          errorMessage: event.message,
        }));
        if (event.code !== "aborted") {
          onError("Response failed", event.message);
        }
        return errorAssistantId;
      }

      return assistantId;
    },
    [onError, updateAssistant],
  );

  const runStream = useCallback(
    async (input: {
      conversation: string;
      body: Record<string, unknown>;
      assistantPlaceholderId: string;
      userTempId: string | null;
    }) => {
      const controller = new AbortController();
      abortRef.current = controller;
      streamingRef.current = true;
      setIsStreaming(true);
      setStreamingId(input.assistantPlaceholderId);
      setReasoningNotice(null);

      let assistantId = input.assistantPlaceholderId;

      try {
        await streamChat({
          body: { ...input.body, conversationId: input.conversation },
          signal: controller.signal,
          onEvent: (event) => {
            assistantId = applyEvent(event, assistantId, input.userTempId);
          },
        });
      } catch (error) {
        if (controller.signal.aborted || (error instanceof DOMException && error.name === "AbortError")) {
          setMessages((current) =>
            current.map((message) =>
              message.id === assistantId || message.id === input.assistantPlaceholderId
                ? {
                    ...message,
                    status: "interrupted",
                    errorMessage:
                      message.content.trim().length > 0
                        ? "Generation was stopped before completion."
                        : null,
                  }
                : message,
            ),
          );
        } else {
          const message = friendlyError(error);
          setMessages((current) =>
            current.map((item) =>
              item.id === assistantId || item.id === input.assistantPlaceholderId
                ? {
                    ...item,
                    status: "failed",
                    errorMessage: message,
                  }
                : item,
            ),
          );
          onError("Message not sent", message);
        }
      } finally {
        abortRef.current = null;
        streamingRef.current = false;
        setIsStreaming(false);
        setStreamingId(null);
        void queryClient.invalidateQueries({ queryKey: ["conversations"] });
        void queryClient.invalidateQueries({ queryKey: ["usage"] });
      }
    },
    [applyEvent, onError, queryClient],
  );

  const sendMessage = useCallback(
    async (rawContent: string, attachments: MessageAttachment[] = []) => {
      if (streamingRef.current) return;
      const content = rawContent.trim();
      if (!content && attachments.length === 0) return;
      if (!providerId || !modelId) {
        onError("No model selected", "Add a provider and choose a model in Settings.");
        return;
      }

      let conversation = activeId;
      try {
        conversation = await ensureConversation();
      } catch (error) {
        onError("Could not start a conversation", friendlyError(error));
        return;
      }

      const requestId = crypto.randomUUID();
      const userTempId = makeTempId("user");
      const assistantTempId = makeTempId("assistant");
      const createdAt = nowIso();

      const optimisticUser: Message = {
        id: userTempId,
        conversationId: conversation,
        role: "user",
        content,
        status: "complete",
        providerId,
        modelId,
        providerMetadata: null,
        usage: null,
        errorMessage: null,
        attachments: attachments.length > 0 ? attachments : null,
        createdAt,
      };
      const optimisticAssistant: Message = {
        id: assistantTempId,
        conversationId: conversation,
        role: "assistant",
        content: "",
        status: "pending",
        providerId,
        modelId,
        providerMetadata: null,
        usage: null,
        errorMessage: null,
        attachments: null,
        createdAt: new Date(Date.now() + 1).toISOString(),
      };

      setMessages((current) => [...current, optimisticUser, optimisticAssistant]);

      await runStream({
        conversation,
        assistantPlaceholderId: assistantTempId,
        userTempId,
        body: {
          content,
          requestId,
          providerId,
          modelId,
          reasoningPreset,
          tokenCategory,
          ...(attachments.length > 0 ? { attachments } : {}),
        },
      });
    },
    [activeId, ensureConversation, modelId, onError, providerId, reasoningPreset, runStream, tokenCategory],
  );

  const regenerate = useCallback(
    async (messageId: string) => {
      if (streamingRef.current || !activeId) return;
      if (!providerId || !modelId) {
        onError("No model selected", "Choose a model before regenerating.");
        return;
      }
      setMessages((current) =>
        current.map((message) =>
          message.id === messageId
            ? {
                ...message,
                content: "",
                status: "pending",
                errorMessage: null,
                usage: null,
              }
            : message,
        ),
      );
      await runStream({
        conversation: activeId,
        assistantPlaceholderId: messageId,
        userTempId: null,
        body: {
          requestId: crypto.randomUUID(),
          providerId,
          modelId,
          reasoningPreset,
          tokenCategory,
          regenerateMessageId: messageId,
        },
      });
    },
    [activeId, modelId, onError, providerId, reasoningPreset, runStream, tokenCategory],
  );

  const retry = useCallback(
    async (messageId: string) => {
      if (!activeId) return;
      const target = messagesRef.current.find((message) => message.id === messageId);
      if (!target || target.role !== "assistant") return;

      if (!messageId.startsWith("assistant-")) {
        await regenerate(messageId);
        return;
      }

      // A request failed before the server assigned a message ID. Reload what
      // was actually persisted, then retry the last assistant turn if present.
      try {
        const persisted = await loadMessages(activeId, { limit: 100 });
        setMessages(persisted);
        loadedKeyRef.current = activeId;
        const lastAssistant = [...persisted]
          .reverse()
          .find((message) => message.role === "assistant");
        if (lastAssistant) {
          await regenerate(lastAssistant.id);
        } else {
          const lastUser = [...persisted].reverse().find((m) => m.role === "user");
          if (lastUser) await sendMessage(lastUser.content, lastUser.attachments ?? []);
        }
      } catch (error) {
        onError("Could not retry", friendlyError(error));
      }
    },
    [activeId, onError, regenerate, sendMessage],
  );

  const stop = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const loadOlder = useCallback(async () => {
    if (!activeId || loadingOlder) return;
    const oldest = messagesRef.current[0];
    if (!oldest) return;
    setLoadingOlder(true);
    try {
      const older = await loadMessages(activeId, {
        before: oldest.createdAt,
        limit: 80,
      });
      if (older.length === 0) {
        setHasOlder(false);
      } else {
        setMessages((current) => {
          const ids = new Set(current.map((message) => message.id));
          return [...older.filter((message) => !ids.has(message.id)), ...current];
        });
        setHasOlder(older.length === 80);
      }
    } catch (error) {
      onError("Could not load older messages", friendlyError(error));
    } finally {
      setLoadingOlder(false);
    }
  }, [activeId, loadingOlder, onError]);

  const resetForNewChat = useCallback(() => {
    abortRef.current?.abort();
    setActiveId(null);
    setMessages([]);
    setStreamingId(null);
    setReasoningNotice(null);
    setHasOlder(false);
    loadedKeyRef.current = null;
  }, []);

  return {
    conversationId: activeId,
    messages,
    isLoading: Boolean(activeId) && query.isLoading,
    loadError: query.isError ? friendlyError(query.error) : null,
    reloadMessages: query.refetch,
    isStreaming,
    streamingId,
    reasoningNotice,
    hasOlder,
    loadingOlder,
    sendMessage,
    stop,
    regenerate,
    retry,
    loadOlder,
    resetForNewChat,
  };
}
