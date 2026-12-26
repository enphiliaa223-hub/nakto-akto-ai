import type { VercelRequest, VercelResponse } from "@vercel/node";
import type {
  ChatStreamEvent,
  Message,
  MessageAttachment,
  MessageUsage,
  ReasoningPreset,
  TokenCategory,
  TokenCategoryChoice,
} from "../shared/types.js";
import { readEnv } from "./env.js";
import { ApiError, ProviderRequestError, isAbortError } from "./errors.js";
import { sendSseHeaders, writeSse } from "./http.js";
import { redactSecrets, safeLog } from "./redact.js";
import {
  categoryTokenBudget,
  estimateTokens,
  newestInputTokens,
  resolveTokenCategory,
  trimHistory,
} from "./tokens.js";
import {
  assertWithinTokenBudget,
  getTokenUsageSummary,
  invalidateTokenUsage,
} from "./usage.js";
import {
  authenticate,
  getUserClient,
  type AuthenticatedRequest,
} from "./supabase.js";
import { checkRateLimit } from "./rate-limit.js";
import { adapterForType } from "./providers/chat.js";
import { resolveReasoning, modelForRequest } from "./providers/reasoning.js";
import { decryptProviderKey, getProviderRecord } from "./providers/service.js";
import type { ChatTurn } from "./providers/types.js";

interface ChatRequestBody {
  conversationId?: string | null;
  content?: string;
  requestId: string;
  providerId: string;
  modelId: string;
  reasoningPreset: ReasoningPreset;
  tokenCategory?: TokenCategoryChoice;
  regenerateMessageId?: string;
  titleHint?: string;
  attachments?: MessageAttachment[];
}

interface DbMessageRow {
  id: string;
  conversation_id: string;
  user_id: string;
  role: "user" | "assistant" | "system";
  content: string;
  status: "pending" | "complete" | "failed" | "interrupted";
  provider_id: string | null;
  model_id: string | null;
  provider_metadata: Record<string, unknown> | null;
  usage: MessageUsage | null;
  error_message: string | null;
  attachments: MessageAttachment[] | null;
  client_request_id: string | null;
  created_at: string;
}

const MAX_IMAGE_BYTES = 1_600_000;
const MAX_FILE_TEXT = 20_000;
const MAX_TOTAL_FILE_TEXT = 20_000;

export function sanitizeAttachments(
  input: MessageAttachment[] | undefined,
): MessageAttachment[] {
  if (!input?.length) return [];

  const clean: MessageAttachment[] = [];
  let imageBytes = 0;
  let fileTextChars = 0;

  for (const item of input.slice(0, 4)) {
    if (item.kind === "image") {
      const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(
        item.dataUrl ?? "",
      );
      if (!match) continue;
      const bytes = Math.ceil((match[2].length * 3) / 4);
      imageBytes += bytes;
      if (imageBytes > MAX_IMAGE_BYTES) {
        throw new ApiError(
          413,
          "attachments_too_large",
          "Images are limited to about 1.5 MB in total. Try a smaller photo.",
        );
      }
      clean.push({
        id: item.id,
        kind: "image",
        name: item.name.slice(0, 180),
        mimeType: match[1],
        size: bytes,
        dataUrl: item.dataUrl,
      });
    } else {
      const remaining = Math.max(0, MAX_TOTAL_FILE_TEXT - fileTextChars);
      const text =
        typeof item.text === "string"
          ? item.text.slice(0, Math.min(MAX_FILE_TEXT, remaining))
          : "";
      fileTextChars += text.length;
      clean.push({
        id: item.id,
        kind: "file",
        name: item.name.slice(0, 180),
        mimeType: item.mimeType.slice(0, 120),
        size: Math.min(item.size, 8_000_000),
        text: text || undefined,
      });
    }
  }

  return clean;
}

function mapMessage(row: DbMessageRow): Message {
  return {
    id: row.id,
    conversationId: row.conversation_id,
    role: row.role,
    content: row.content,
    status: row.status,
    providerId: row.provider_id,
    modelId: row.model_id,
    providerMetadata: row.provider_metadata,
    usage: row.usage,
    errorMessage: row.error_message,
    attachments: row.attachments ?? null,
    createdAt: row.created_at,
  };
}

export function deriveTitle(content: string): string {
  const cleaned = content
    .replace(/[`#>*_~[\]]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "New conversation";
  const words = cleaned.split(" ");
  let title = "";
  for (const word of words) {
    if ((title + " " + word).trim().length > 52) break;
    title = `${title} ${word}`.trim();
  }
  return title || cleaned.slice(0, 52);
}

async function loadHistory(
  auth: AuthenticatedRequest,
  conversationId: string,
  preset: ReasoningPreset,
  historyBudget: number,
  excludeMessageId?: string,
): Promise<ChatTurn[]> {
  const client = getUserClient(auth.accessToken);
  let result = await client
    .from("messages")
    .select("role,content,status,id,created_at,attachments")
    .eq("conversation_id", conversationId)
    .eq("user_id", auth.user.id)
    .order("created_at", { ascending: false })
    .limit(60);

  // The attachments column is an additive migration. Until it is applied,
  // keep chat working with text-only history.
  if (result.error?.code === "42703") {
    const fallback = await client
      .from("messages")
      .select("role,content,status,id,created_at")
      .eq("conversation_id", conversationId)
      .eq("user_id", auth.user.id)
      .order("created_at", { ascending: false })
      .limit(60);
    result = fallback as unknown as typeof result;
  }

  const { data, error } = result;
  if (error) {
    throw new ApiError(500, "history_load_failed", "Could not load conversation history.");
  }

  const rows = (data ?? []) as Array<{
    role: "user" | "assistant" | "system";
    content: string;
    status: string;
    id: string;
    attachments: MessageAttachment[] | null;
  }>;

  const ordered = rows
    .filter((row) => {
      if (row.id === excludeMessageId) return false;
      if (row.status === "failed" && !row.content.trim()) return false;
      if (!row.content.trim() && !row.attachments?.length) return false;
      return (
        row.role === "user" || row.role === "assistant" || row.role === "system"
      );
    })
    .reverse();

  // Images are the most expensive part of a request, so only the newest user
  // turn keeps them. Older images become a short placeholder instead of being
  // re-uploaded on every single message.
  const lastUserIndex = ordered.reduce(
    (found, row, index) => (row.role === "user" ? index : found),
    -1,
  );

  const turns: ChatTurn[] = ordered.map((row, index) => {
    const turn: ChatTurn = { role: row.role, content: row.content };
    if (row.role !== "user" || !row.attachments?.length) return turn;

    const isNewest = index === lastUserIndex;
    const files = row.attachments.filter(
      (item) => item.kind === "file" && (item.text?.length ?? 0) > 0,
    );
    const images = row.attachments.filter(
      (item) => item.kind === "image" && item.dataUrl?.startsWith("data:image/"),
    );

    if (files.length > 0) {
      if (isNewest) {
        const blocks = files.map(
          (file) =>
            `--- Attached file: ${file.name} ---\n${file.text}\n--- End of ${file.name} ---`,
        );
        turn.content = [row.content, ...blocks].filter(Boolean).join("\n\n");
      } else {
        turn.content = `${row.content}\n\n[Earlier file attachment(s) not re-sent: ${files
          .map((file) => file.name)
          .join(", ")}.]`;
      }
    }

    if (images.length > 0) {
      if (isNewest) {
        turn.images = images
          .map((image) => {
            const match = /^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i.exec(
              image.dataUrl ?? "",
            );
            return {
              mimeType: match?.[1] ?? "image/jpeg",
              data: match?.[2] ?? "",
            };
          })
          .filter((image) => image.data.length > 0);
      } else {
        turn.content = `${turn.content}\n\n[${images.length} image(s) attached earlier were not re-sent to keep this request small.]`;
      }
    }

    return turn;
  });

  return trimHistory(turns, preset, historyBudget);
}

async function assertConversation(
  auth: AuthenticatedRequest,
  conversationId: string,
) {
  const client = getUserClient(auth.accessToken);
  const { data, error } = await client
    .from("conversations")
    .select("id,title,provider_id,model_id,user_id")
    .eq("id", conversationId)
    .eq("user_id", auth.user.id)
    .maybeSingle();
  if (error) {
    throw new ApiError(500, "conversation_load_failed", "Could not load the conversation.");
  }
  if (!data) {
    throw new ApiError(404, "conversation_not_found", "Conversation not found.");
  }
  return data as {
    id: string;
    title: string;
    provider_id: string | null;
    model_id: string | null;
    user_id: string;
  };
}

export async function handleChat(
  req: VercelRequest,
  res: VercelResponse,
  body: ChatRequestBody,
): Promise<void> {
  const auth = await authenticate(req);
  if (!auth.isOwner) {
    throw new ApiError(403, "forbidden", "This workspace is restricted to the owner.");
  }

  const limit = checkRateLimit(`chat:${auth.user.id}`, 30, 60_000);
  if (!limit.allowed) {
    res.setHeader("Retry-After", String(limit.retryAfterSeconds));
    throw new ApiError(
      429,
      "rate_limited",
      "Too many chat requests. Wait a moment and try again.",
      true,
    );
  }

  if (!body.conversationId) {
    throw new ApiError(400, "conversation_required", "A conversation is required.");
  }
  if (!body.regenerateMessageId && !body.content?.trim() && !body.attachments?.length) {
    throw new ApiError(400, "empty_message", "Enter a message before sending.");
  }
  if (body.content && body.content.length > 24_000) {
    throw new ApiError(413, "message_too_large", "Messages are limited to 24,000 characters.");
  }

  const attachments = sanitizeAttachments(body.attachments);

  const conversation = await assertConversation(auth, body.conversationId);
  const provider = await getProviderRecord(auth.user.id, body.providerId);
  if (!provider.enabled) {
    throw new ApiError(
      409,
      "provider_disabled",
      "This provider is disabled. Enable it in Settings before sending a message.",
    );
  }
  const modelId = body.modelId.trim();
  if (!modelId || modelId.length > 200) {
    throw new ApiError(400, "invalid_model", "Select a valid model.");
  }

  // A text-only model cannot see an image, and sending the image bytes anyway
  // wastes money and produces "I can't see the image" replies. Only enforce
  // this when the provider catalog gave us an explicit remote capability;
  // custom OpenAI-compatible gateways may support vision without advertising it.
  const hasImages = attachments.some((item) => item.kind === "image");
  if (hasImages && provider.type !== "openai-compatible") {
    const model = modelForRequest(provider, modelId);
    if (
      model &&
      model.source === "remote" &&
      !model.capabilities.vision
    ) {
      throw new ApiError(
        400,
        "model_no_vision",
        "Model yang dipilih tidak bisa melihat gambar. Pilih model vision (mis. GPT-4o, Claude, Gemini, atau model OpenRouter dengan input gambar), atau hapus gambarnya.",
      );
    }
  }

  const apiKey = decryptProviderKey(provider);
  const adapter = adapterForType(provider.type);
  const reasoning = resolveReasoning(provider, modelId, body.reasoningPreset);
  const userClient = getUserClient(auth.accessToken);

  // Never accept a photo/file and then silently save the message without it.
  // The attachments column arrives with an additive migration; if it is still
  // missing, the owner gets a clear "not active yet" error instead of a model
  // that cannot see the upload.
  if (attachments.length > 0) {
    const probe = await userClient
      .from("messages")
      .select("attachments")
      .limit(1);
    if (probe.error?.code === "42703") {
      throw new ApiError(
        409,
        "attachments_not_ready",
        "Photo and file support needs the latest database migration. Run 20261025000000_chat_attachments.sql in Supabase first.",
      );
    }
  }

  let inheritedCategory: TokenCategory | null = null;
  if (body.regenerateMessageId) {
    const { data: prior } = await userClient
      .from("messages")
      .select("provider_metadata")
      .eq("id", body.regenerateMessageId)
      .eq("conversation_id", conversation.id)
      .eq("user_id", auth.user.id)
      .maybeSingle();
    const stored = (
      prior as { provider_metadata?: Record<string, unknown> | null } | null
    )?.provider_metadata?.category;
    if (
      stored === "chat" ||
      stored === "code" ||
      stored === "analysis" ||
      stored === "document" ||
      stored === "image"
    ) {
      inheritedCategory = stored;
    }
  }

  const category = resolveTokenCategory(
    body.tokenCategory,
    body.content ?? "",
    attachments,
    inheritedCategory,
  );
  const tokenBudget = categoryTokenBudget(category, body.reasoningPreset);
  const newestTokens = newestInputTokens(body.content ?? "", attachments);

  if (newestTokens > tokenBudget.historyTokens) {
    throw new ApiError(
      413,
      "request_too_large",
      `Pesan dan lampiran untuk kategori ${category} terlalu besar (≈${newestTokens.toLocaleString("id-ID")} token; batas ≈${tokenBudget.historyTokens.toLocaleString("id-ID")}). Pilih kategori yang lebih besar, perkecil lampiran, atau pendekkan pesan.`,
    );
  }

  const usageSummary = await getTokenUsageSummary(auth);
  assertWithinTokenBudget(
    usageSummary,
    tokenBudget.historyTokens + tokenBudget.maxOutputTokens,
  );

  let assistantRow: DbMessageRow;
  let userMessage: Message | undefined;
  let existingAssistantId: string | null = null;

  if (body.regenerateMessageId) {
    const { data: target, error } = await userClient
      .from("messages")
      .select("id,role,conversation_id,user_id,created_at")
      .eq("id", body.regenerateMessageId)
      .eq("conversation_id", conversation.id)
      .eq("user_id", auth.user.id)
      .maybeSingle();
    if (error || !target) {
      throw new ApiError(404, "message_not_found", "The message to regenerate was not found.");
    }
    if (target.role !== "assistant") {
      throw new ApiError(400, "invalid_regenerate_target", "Only assistant messages can be regenerated.");
    }
    const { data: later } = await userClient
      .from("messages")
      .select("id")
      .eq("conversation_id", conversation.id)
      .eq("user_id", auth.user.id)
      .gt("created_at", target.created_at)
      .limit(1);
    if (later && later.length > 0) {
      throw new ApiError(
        409,
        "not_latest_message",
        "Only the latest assistant response can be regenerated.",
      );
    }

    const { data: updated, error: updateError } = await userClient
      .from("messages")
      .update({
        content: "",
        status: "pending",
        provider_id: provider.id,
        model_id: modelId,
        provider_metadata: null,
        usage: null,
        error_message: null,
      })
      .eq("id", target.id)
      .eq("user_id", auth.user.id)
      .select("*")
      .single();
    if (updateError || !updated) {
      throw new ApiError(500, "message_update_failed", "Could not prepare the message for regeneration.");
    }
    assistantRow = updated as unknown as DbMessageRow;
    existingAssistantId = assistantRow.id;
  } else {
    const content = body.content?.trim() ?? "";
    let { data: insertedUser, error: userError } = await userClient
      .from("messages")
      .insert({
        conversation_id: conversation.id,
        user_id: auth.user.id,
        role: "user",
        content,
        status: "complete",
        client_request_id: body.requestId,
        attachments: attachments.length > 0 ? attachments : null,
      })
      .select("*")
      .single();

    if (userError?.code === "42703") {
      ({ data: insertedUser, error: userError } = await userClient
        .from("messages")
        .insert({
          conversation_id: conversation.id,
          user_id: auth.user.id,
          role: "user",
          content,
          status: "complete",
          client_request_id: body.requestId,
        })
        .select("*")
        .single());
    }

    let userRow = insertedUser as unknown as DbMessageRow | null;
    if (userError?.code === "23505") {
      const { data: existing } = await userClient
        .from("messages")
        .select("*")
        .eq("conversation_id", conversation.id)
        .eq("client_request_id", body.requestId)
        .eq("role", "user")
        .maybeSingle();
      userRow = existing as unknown as DbMessageRow | null;
    } else if (userError || !userRow) {
      safeLog("error", "Failed to save user message", { code: userError?.code });
      throw new ApiError(500, "message_save_failed", "Could not save your message.");
    }

    if (!userRow) {
      throw new ApiError(500, "message_save_failed", "Could not save your message.");
    }

    userMessage = mapMessage(userRow);

    const { data: insertedAssistant, error: assistantError } = await userClient
      .from("messages")
      .insert({
        conversation_id: conversation.id,
        user_id: auth.user.id,
        role: "assistant",
        content: "",
        status: "pending",
        provider_id: provider.id,
        model_id: modelId,
        client_request_id: body.requestId,
      })
      .select("*")
      .single();

    if (assistantError?.code === "23505") {
      const { data: existing } = await userClient
        .from("messages")
        .select("*")
        .eq("conversation_id", conversation.id)
        .eq("client_request_id", body.requestId)
        .eq("role", "assistant")
        .maybeSingle();
      if (!existing) {
        throw new ApiError(500, "message_save_failed", "Could not create the assistant message.");
      }
      assistantRow = existing as unknown as DbMessageRow;
      existingAssistantId = assistantRow.id;
    } else if (assistantError || !insertedAssistant) {
      safeLog("error", "Failed to create assistant message", { code: assistantError?.code });
      throw new ApiError(500, "message_save_failed", "Could not create the assistant message.");
    } else {
      assistantRow = insertedAssistant as unknown as DbMessageRow;
    }

    const title = conversation.title?.trim();
    if (!title || title === "New conversation") {
      const titleSource = content || attachments[0]?.name || "New conversation";
      await userClient
        .from("conversations")
        .update({ title: deriveTitle(titleSource), updated_at: new Date().toISOString() })
        .eq("id", conversation.id)
        .eq("user_id", auth.user.id);
    } else {
      await userClient
        .from("conversations")
        .update({ updated_at: new Date().toISOString() })
        .eq("id", conversation.id)
        .eq("user_id", auth.user.id);
    }
  }

  await userClient
    .from("conversations")
    .update({
      provider_id: provider.id,
      model_id: modelId,
      updated_at: new Date().toISOString(),
    })
    .eq("id", conversation.id)
    .eq("user_id", auth.user.id);

  const history = await loadHistory(
    auth,
    conversation.id,
    body.reasoningPreset,
    tokenBudget.historyTokens,
    existingAssistantId ?? undefined,
  );

  if (history.length === 0) {
    throw new ApiError(400, "empty_conversation", "There is no message content to send.");
  }

  sendSseHeaders(res);

  const controller = new AbortController();
  let completedNormally = false;

  const abortIfOpen = () => {
    if (!completedNormally) {
      controller.abort();
    }
  };
  req.on("aborted", abortIfOpen);
  res.on("close", abortIfOpen);

  const keepAlive = setInterval(() => {
    if (!res.writableEnded) res.write(": keep-alive\n\n");
  }, 15_000);

  const estimatedInputTokens = history.reduce(
    (total, turn) =>
      total +
      estimateTokens(turn.content) +
      4 +
      (turn.images?.length ?? 0) * 1_000,
    0,
  );

  const meta: ChatStreamEvent = {
    type: "meta",
    conversationId: conversation.id,
    userMessage,
    assistantMessageId: assistantRow.id,
    providerName: provider.name,
    providerId: provider.id,
    modelId,
    category,
    tokenBudget: {
      category,
      historyTokens: tokenBudget.historyTokens,
      estimatedInputTokens,
      maxOutputTokens: tokenBudget.maxOutputTokens,
      dailyRemaining: Math.max(
        0,
        usageSummary.dailyBudget - usageSummary.todayTokens,
      ),
      monthlyRemaining: Math.max(
        0,
        usageSummary.monthlyBudget - usageSummary.monthTokens,
      ),
    },
    reasoning: {
      requested: body.reasoningPreset,
      applied: reasoning.applied,
      note: reasoning.note,
      mode: reasoning.mode,
    },
  };
  writeSse(res, "meta", meta);

  let content = "";
  let usage: MessageUsage | null = null;
  let streamError: unknown = null;
  let aborted = false;
  let lastCheckpoint = Date.now();
  let checkpointedLength = 0;

  try {
    const env = readEnv();
    const stream = adapter.streamChat(provider, apiKey, {
      model: modelId,
      messages: history,
      reasoningPreset: body.reasoningPreset,
      maxOutputTokens: tokenBudget.maxOutputTokens,
      signal: controller.signal,
      appOrigin: env.APP_ORIGIN || undefined,
    });

    for await (const delta of stream) {
      if (delta.text) {
        content += delta.text;
        writeSse(res, "delta", { type: "delta", text: delta.text });
        // Checkpoint partial text so a disconnected client leaves an
        // accurately recoverable record instead of a permanently pending row.
        if (Date.now() - lastCheckpoint > 2000 && content.length > checkpointedLength) {
          lastCheckpoint = Date.now();
          checkpointedLength = content.length;
          await userClient
            .from("messages")
            .update({ content, status: "pending" })
            .eq("id", assistantRow.id)
            .eq("user_id", auth.user.id)
            .then(() => undefined);
        }
      }
      if (delta.usage) {
        usage = delta.usage;
        writeSse(res, "usage", { type: "usage", usage });
      }
    }

    if (!content.trim()) {
      throw new ProviderRequestError(
        "The provider completed the request without returning any text. The model may have consumed its output budget on hidden reasoning or refused the request.",
        { code: "empty_response", status: 502, retryable: true },
      );
    }

    completedNormally = true;
  } catch (error) {
    if (controller.signal.aborted || isAbortError(error)) {
      aborted = true;
    } else {
      streamError = error;
    }
  } finally {
    clearInterval(keepAlive);
    req.off("aborted", abortIfOpen);
    res.off("close", abortIfOpen);
  }

  const status = aborted
    ? content.trim()
      ? "interrupted"
      : "interrupted"
    : streamError
      ? "failed"
      : "complete";
  const errorMessage = streamError
    ? redactSecrets(
        streamError instanceof Error
          ? streamError.message
          : "The provider request failed.",
        400,
      )
    : aborted
      ? "Generation was stopped before completion."
      : null;

  // Some OpenAI-compatible gateways ignore stream_options.include_usage. An
  // uncounted response would silently escape the daily budget, so fall back to
  // the same local estimate used before the request.
  const usageWasReported = usage !== null;
  if (!usage && content.trim()) {
    const promptTokens = estimatedInputTokens;
    const completionTokens = estimateTokens(content);
    usage = {
      promptTokens,
      completionTokens,
      totalTokens: promptTokens + completionTokens,
    };
  }

  const providerMetadata = {
    providerName: provider.name,
    providerType: provider.type,
    modelId,
    category,
    reasoningPreset: body.reasoningPreset,
    reasoningApplied: reasoning.applied,
    reasoningNote: reasoning.note ?? null,
    aborted,
    usageEstimated: !usageWasReported && Boolean(usage),
  };

  const { data: saved, error: saveError } = await userClient
    .from("messages")
    .update({
      content,
      status,
      usage,
      error_message: errorMessage,
      provider_metadata: providerMetadata,
    })
    .eq("id", assistantRow.id)
    .eq("user_id", auth.user.id)
    .select("*")
    .single();

  if (saveError || !saved) {
    safeLog("error", "Failed to persist assistant message", { code: saveError?.code });
  }

  invalidateTokenUsage(auth.user.id);

  const message = saved
    ? mapMessage(saved as unknown as DbMessageRow)
    : {
        ...mapMessage(assistantRow),
        content,
        status,
        usage,
        errorMessage,
        providerMetadata,
      };

  if (aborted) {
    if (!res.writableEnded) {
      writeSse(res, "error", {
        type: "error",
        code: "aborted",
        message: "Generation was stopped.",
        retryable: true,
        assistantMessageId: assistantRow.id,
      });
    }
  } else if (streamError) {
    const providerError =
      streamError instanceof ProviderRequestError ? streamError : null;
    safeLog("warn", "Chat generation failed", {
      code: providerError?.code ?? "chat_error",
      providerStatus: providerError?.providerStatus,
    });
    if (!res.writableEnded) {
      writeSse(res, "error", {
        type: "error",
        code: providerError?.code ?? "generation_failed",
        message: errorMessage ?? "The provider request failed.",
        retryable: providerError?.retryable ?? true,
        status: providerError?.status,
        assistantMessageId: assistantRow.id,
      });
    }
  } else if (!res.writableEnded) {
    writeSse(res, "done", { type: "done", message });
  }

  if (!res.writableEnded) res.end();
}
