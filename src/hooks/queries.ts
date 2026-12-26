import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import type {
  Conversation,
  ProviderModel,
  ProviderSummary,
  SearchConversationResult,
  TokenUsageSummary,
  UserPreferences,
} from "../../shared/types";
import { apiRequest } from "../lib/api";
import {
  createConversation,
  deleteConversation,
  getConversation,
  getPreferences,
  listConversations,
  loadMessages,
  renameConversation,
  savePreferences,
  searchConversations,
  updateConversationSelection,
} from "../lib/db";
import { appConfig } from "../lib/config";

const PAGE_SIZE = 25;

export const queryKeys = {
  conversations: (search: string) => ["conversations", search] as const,
  messages: (id: string) => ["messages", id] as const,
  conversation: (id: string) => ["conversation", id] as const,
  providers: ["providers"] as const,
  models: (providerSignature: string) => ["models", providerSignature] as const,
  preferences: ["preferences"] as const,
  usage: ["usage"] as const,
};

export function useConversationList(search: string) {
  return useInfiniteQuery({
    queryKey: queryKeys.conversations(search),
    initialPageParam: 0,
    queryFn: async ({ pageParam }) => {
      if (search.trim()) {
        return searchConversations(search.trim(), PAGE_SIZE, pageParam);
      }
      return listConversations(PAGE_SIZE, pageParam);
    },
    getNextPageParam: (lastPage, _pages, lastPageParam) =>
      lastPage.length === PAGE_SIZE ? lastPageParam + PAGE_SIZE : undefined,
    staleTime: 15_000,
  });
}

export function useProviders() {
  return useQuery({
    queryKey: queryKeys.providers,
    queryFn: async () => {
      const result = await apiRequest<{ providers: ProviderSummary[] }>("/providers");
      return result.providers;
    },
    staleTime: 30_000,
  });
}

interface ModelCatalogResult {
  models: ProviderModel[];
  errors: Record<string, string>;
}

export function useModelCatalog(providers: ProviderSummary[] | undefined) {
  const enabled = (providers ?? []).filter((provider) => provider.enabled);
  const signature = enabled
    .map((provider) => `${provider.id}:${provider.updatedAt}`)
    .sort()
    .join("|");
  return useQuery<ModelCatalogResult>({
    queryKey: queryKeys.models(signature),
    enabled: enabled.length > 0,
    staleTime: 10 * 60_000,
    gcTime: 30 * 60_000,
    queryFn: async () => {
      const results = await Promise.allSettled(
        enabled.map(async (provider) => {
          const response = await apiRequest<{ models: ProviderModel[] }>(
            `/providers/${provider.id}/models`,
          );
          return { provider, models: response.models };
        }),
      );
      const models: ProviderModel[] = [];
      const errors: Record<string, string> = {};
      results.forEach((result, index) => {
        const provider = enabled[index];
        if (!provider) return;
        if (result.status === "fulfilled") {
          models.push(...result.value.models);
        } else {
          errors[provider.id] =
            result.reason instanceof Error
              ? result.reason.message
              : "Could not load this model catalog.";
        }
      });
      models.sort(
        (a, b) =>
          a.providerName.localeCompare(b.providerName) || a.name.localeCompare(b.name),
      );
      return { models, errors };
    },
  });
}

export function useConversation(conversationId: string | null) {
  return useQuery({
    queryKey: queryKeys.conversation(conversationId ?? "none"),
    enabled: Boolean(conversationId),
    queryFn: () => getConversation(conversationId!),
    staleTime: 30_000,
  });
}

export function useMessages(conversationId: string | null) {
  return useQuery({
    queryKey: queryKeys.messages(conversationId ?? "none"),
    enabled: Boolean(conversationId),
    queryFn: () => loadMessages(conversationId!, { limit: 100 }),
    staleTime: 60_000,
  });
}

export function usePreferences() {
  return useQuery<UserPreferences>({
    queryKey: queryKeys.preferences,
    queryFn: () => getPreferences(),
    staleTime: 60_000,
  });
}

export function useTokenUsage() {
  return useQuery<TokenUsageSummary>({
    queryKey: queryKeys.usage,
    queryFn: () => apiRequest<TokenUsageSummary>("/usage"),
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
}

export function useCreateConversation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: createConversation,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["conversations"] });
    },
  });
}

export function useRenameConversation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, title }: { id: string; title: string }) =>
      renameConversation(id, title),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["conversations"] });
    },
  });
}

export function useDeleteConversation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deleteConversation(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["conversations"] });
    },
  });
}

export function useUpdateConversationSelection() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      providerId,
      modelId,
    }: {
      id: string;
      providerId: string;
      modelId: string;
    }) => updateConversationSelection(id, providerId, modelId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["conversations"] });
    },
  });
}

export function useSavePreferences() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: Partial<UserPreferences>) => savePreferences(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.preferences });
      void queryClient.invalidateQueries({ queryKey: queryKeys.usage });
    },
  });
}

export function useSettingsSummary() {
  return useQuery({
    queryKey: ["app-info"],
    queryFn: () =>
      apiRequest<{
        status: string;
        configured: boolean;
        database: "ok" | "unavailable" | "not_configured";
        missing: string[];
        service: string;
        version: string;
        time: string;
      }>("/health"),
    staleTime: 60_000,
    retry: 1,
  });
}

export type ConversationListItem = Conversation | SearchConversationResult;
export { appConfig, PAGE_SIZE };
