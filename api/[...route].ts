import type { VercelRequest, VercelResponse } from "@vercel/node";
import { z } from "zod";
/* ponytail: keep the function self-contained. @vercel/node emits ESM and does
   not bundle local imports, so server/shared modules cannot be resolved at runtime. */
const PROVIDER_TYPES = [
  "openrouter",
  "openai",
  "openai-compatible",
  "anthropic",
  "google",
] as const;
const REASONING_PRESETS = ["low", "high", "max"] as const;
const TOKEN_CATEGORY_CHOICES = [
  "auto",
  "chat",
  "code",
  "analysis",
  "document",
  "image",
] as const;
import {
  assertSameOrigin,
  changePassword,
  cookieSessionOwnerId,
  loginWithPassword,
  logout,
  logoutEverywhere,
  requireRequestHeader,
  restoreSession,
  setVerificationAnswer,
} from "../server/auth.js";
import { clearBackground, saveBackground, sendBackground } from "../server/background.js";
import { handleChat } from "../server/chat.js";
import { getMissingEnv } from "../server/env.js";
import { ApiError } from "../server/errors.js";
import {
  applySecurityHeaders,
  getRouteSegments,
  readJsonBody,
  sendError,
  sendJson,
} from "../server/http.js";
import { checkRateLimit } from "../server/rate-limit.js";
import { redactSecrets, safeLog } from "../server/redact.js";
import { authenticate, getAdminClient, requireOwner } from "../server/supabase.js";
import { getTokenUsageSummary } from "../server/usage.js";
import {
  createProvider,
  deleteProvider,
  discoverModels,
  getProviderRecord,
  listProviders,
  mapProviderSummary,
  testDraftProviderConnection,
  testProviderConnection,
  testProviderModel,
  updateProvider,
} from "../server/providers/service.js";

const providerTypeSchema = z.enum(PROVIDER_TYPES);
const reasoningSchema = z.enum(REASONING_PRESETS);

const createProviderSchema = z.object({
  name: z.string().trim().min(2).max(60),
  type: providerTypeSchema,
  apiKey: z.string().trim().min(4).max(10_000),
  baseUrl: z.string().trim().max(500).optional().nullable(),
  defaultModel: z.string().trim().max(200).optional().nullable(),
  supportsReasoning: z.boolean().optional(),
});

const updateProviderSchema = z.object({
  name: z.string().trim().min(2).max(60).optional(),
  baseUrl: z.string().trim().max(500).optional().nullable(),
  apiKey: z.string().trim().max(10_000).optional(),
  defaultModel: z.string().trim().max(200).optional().nullable(),
  supportsReasoning: z.boolean().optional(),
  enabled: z.boolean().optional(),
  manualModels: z.array(z.string().trim().min(1).max(200)).max(100).optional(),
});

const testModelSchema = z.object({
  modelId: z.string().trim().min(1).max(200),
});

const loginSchema = z.object({
  password: z.string().min(1).max(1_024),
});

const backgroundSchema = z.object({
  image: z.string().min(32).max(4_000_000),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(1_024),
  newPassword: z.string().min(1).max(1_024),
  verification: z.string().max(64).optional(),
});

const setVerificationSchema = z.object({
  currentPassword: z.string().min(1).max(1_024),
  answer: z.string().min(1).max(64),
  currentAnswer: z.string().max(64).optional(),
});

const attachmentSchema = z.object({
  id: z.string().min(1).max(80),
  kind: z.enum(["image", "file"]),
  name: z.string().min(1).max(180),
  mimeType: z.string().min(1).max(120),
  size: z.number().int().min(0).max(8_000_000),
  dataUrl: z.string().max(2_500_000).optional(),
  // Text extracted in the browser. Without this field Zod strips it and the
  // model receives an empty file marker.
  text: z.string().max(20_000).optional(),
});

export const chatSchema = z.object({
  conversationId: z.string().uuid(),
  content: z.string().max(24_000).optional(),
  requestId: z.string().uuid(),
  providerId: z.string().uuid(),
  modelId: z.string().trim().min(1).max(200),
  reasoningPreset: reasoningSchema,
  tokenCategory: z.enum(TOKEN_CATEGORY_CHOICES).optional(),
  regenerateMessageId: z.string().uuid().optional(),
  titleHint: z.string().max(200).optional(),
  attachments: z.array(attachmentSchema).max(4).optional(),
});

function parseBody<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body);
  if (!result.success) {
    const first = result.error.issues[0];
    throw new ApiError(
      400,
      "validation_error",
      first?.message ? `Invalid request: ${first.message}` : "Invalid request body.",
    );
  }
  return result.data;
}

function requireMethod(req: VercelRequest, methods: string[]): void {
  const method = (req.method ?? "GET").toUpperCase();
  if (!methods.includes(method)) {
    throw new ApiError(405, "method_not_allowed", "Method not allowed.");
  }
}

function enforceProviderLimit(key: string, message: string): void {
  const limit = checkRateLimit(key, 20, 60_000);
  if (!limit.allowed) {
    throw new ApiError(
      429,
      "rate_limited",
      message,
      true,
      limit.retryAfterSeconds,
    );
  }
}

export default async function handler(
  req: VercelRequest,
  res: VercelResponse,
): Promise<void> {
  const requestId = crypto.randomUUID();
  applySecurityHeaders(res);

  if ((req.method ?? "GET").toUpperCase() === "OPTIONS") {
    res.status(204).end();
    return;
  }

  try {
    const segments = getRouteSegments(req);

    if (segments.length === 1 && segments[0] === "health") {      requireMethod(req, ["GET"]);
      const missingEnv = getMissingEnv();
      let database: "ok" | "unavailable" | "not_configured" = "not_configured";
      if (missingEnv.length === 0) {
        try {
          const { error } = await getAdminClient()
            .from("profiles")
            .select("user_id", { head: true, count: "exact" })
            .limit(1);
          database = error ? "unavailable" : "ok";
        } catch {
          database = "unavailable";
        }
      }
      sendJson(res, 200, {
        status: missingEnv.length === 0 && database === "ok" ? "ok" : "degraded",
        configured: missingEnv.length === 0,
        database,
        missing: missingEnv,
        service: "akto-ai",
        version: "1.0.0",
        time: new Date().toISOString(),
      });
      return;
    }

    if (segments.length === 1 && segments[0] === "me") {
      requireMethod(req, ["GET"]);
      const auth = await authenticate(req);
      sendJson(res, 200, {
        authenticated: true,
        isOwner: auth.isOwner,
        userId: auth.user.id,
      });
      return;
    }

    if (segments.length === 1 && segments[0] === "usage") {
      requireMethod(req, ["GET"]);
      const auth = await requireOwner(req);
      const limit = checkRateLimit(`usage:${auth.user.id}`, 60, 60_000);
      if (!limit.allowed) {
        throw new ApiError(
          429,
          "rate_limited",
          "Too many usage requests. Wait a moment and try again.",
          true,
          limit.retryAfterSeconds,
        );
      }
      const summary = await getTokenUsageSummary(auth, { fresh: true });
      sendJson(res, 200, summary);
      return;
    }

    if (segments[0] === "auth") {
      const action = segments[1];

      if (action === "login" && segments.length === 2) {
        requireMethod(req, ["POST"]);
        assertSameOrigin(req);
        requireRequestHeader(req);
        const body = parseBody(
          loginSchema,
          await readJsonBody(req, 8_000),
        );
        const payload = await loginWithPassword(req, res, body.password);
        sendJson(res, 200, payload);
        return;
      }

      if (action === "session" && segments.length === 2) {
        requireMethod(req, ["GET"]);
        const payload = await restoreSession(req, res);
        sendJson(res, 200, payload);
        return;
      }

      if (action === "logout" && segments.length === 2) {
        requireMethod(req, ["POST"]);
        assertSameOrigin(req);
        requireRequestHeader(req);
        await logout(req, res);
        sendJson(res, 200, { signedOut: true });
        return;
      }

      if (action === "logout-all" && segments.length === 2) {
        requireMethod(req, ["POST"]);
        assertSameOrigin(req);
        requireRequestHeader(req);
        const auth = await requireOwner(req);
        await logoutEverywhere(req, auth, res);
        sendJson(res, 200, { signedOut: true });
        return;
      }

      if (action === "password" && segments.length === 2) {
        requireMethod(req, ["POST"]);
        assertSameOrigin(req);
        requireRequestHeader(req);
        const auth = await requireOwner(req);
        const body = parseBody(
          changePasswordSchema,
          await readJsonBody(req, 8_000),
        );
        await changePassword(
          req,
          auth,
          res,
          body.currentPassword,
          body.newPassword,
          body.verification,
        );
        sendJson(res, 200, { changed: true });
        return;
      }

      if (action === "verification" && segments.length === 2) {
        requireMethod(req, ["POST"]);
        assertSameOrigin(req);
        requireRequestHeader(req);
        const auth = await requireOwner(req);
        const body = parseBody(
          setVerificationSchema,
          await readJsonBody(req, 8_000),
        );
        await setVerificationAnswer(
          auth,
          body.currentPassword,
          body.answer,
          body.currentAnswer,
        );
        sendJson(res, 200, { configured: true });
        return;
      }

      throw new ApiError(404, "not_found", "Authentication route not found.");
    }

    if (segments.length === 1 && segments[0] === "background") {
      if ((req.method ?? "GET").toUpperCase() === "GET") {
        const ownerId = await cookieSessionOwnerId(req);
        const version =
          typeof req.query?.v === "string" ? req.query.v.slice(0, 40) : undefined;
        await sendBackground(ownerId, res, version);
        return;
      }

      assertSameOrigin(req);
      const auth = await requireOwner(req);

      if ((req.method ?? "GET").toUpperCase() === "DELETE") {
        await clearBackground(auth.user.id);
        sendJson(res, 200, { removed: true });
        return;
      }

      requireMethod(req, ["POST", "PUT"]);
      const body = parseBody(
        backgroundSchema,
        await readJsonBody(req, 4_000_000),
      );
      const saved = await saveBackground(auth.user.id, body.image);
      sendJson(res, 200, { saved: true, bytes: saved.bytes });
      return;
    }

    if (segments[0] === "providers") {
      const auth = await requireOwner(req);
      assertSameOrigin(req);

      if (segments.length === 1) {
        if (req.method === "GET") {
          const providers = await listProviders(auth.user.id);
          sendJson(res, 200, { providers });
          return;
        }
        if (req.method === "POST") {
          enforceProviderLimit(
            `provider-write:${auth.user.id}`,
            "Too many provider operations.",
          );
          const body = parseBody(createProviderSchema, await readJsonBody(req, 64_000));
          const provider = await createProvider(auth.user.id, body);
          sendJson(res, 201, { provider });
          return;
        }
        throw new ApiError(405, "method_not_allowed", "Method not allowed.");
      }

      const providerId = segments[1];
      if (!providerId) {
        throw new ApiError(404, "not_found", "Provider not found.");
      }

      if (segments.length === 2 && providerId === "test-draft") {
        requireMethod(req, ["POST"]);
        enforceProviderLimit(
          `provider-test:${auth.user.id}`,
          "Too many connection tests.",
        );
        const body = parseBody(createProviderSchema, await readJsonBody(req, 64_000));
        const result = await testDraftProviderConnection(auth.user.id, body);
        sendJson(res, 200, { result });
        return;
      }

      if (segments.length === 2) {
        if (req.method === "GET") {
          const provider = await getProviderRecord(auth.user.id, providerId);
          sendJson(res, 200, { provider: mapProviderSummary(provider) });
          return;
        }
        if (req.method === "PATCH") {
          enforceProviderLimit(
            `provider-write:${auth.user.id}`,
            "Too many provider operations.",
          );
          const body = parseBody(updateProviderSchema, await readJsonBody(req, 64_000));
          const provider = await updateProvider(auth.user.id, providerId, body);
          sendJson(res, 200, { provider });
          return;
        }
        if (req.method === "DELETE") {
          enforceProviderLimit(
            `provider-write:${auth.user.id}`,
            "Too many provider operations.",
          );
          await deleteProvider(auth.user.id, providerId);
          sendJson(res, 200, { deleted: true });
          return;
        }
        throw new ApiError(405, "method_not_allowed", "Method not allowed.");
      }

      if (segments.length === 3 && segments[2] === "test") {
        requireMethod(req, ["POST"]);
        enforceProviderLimit(
          `provider-test:${auth.user.id}`,
          "Too many connection tests.",
        );
        const result = await testProviderConnection(auth.user.id, providerId);
        sendJson(res, 200, { result });
        return;
      }

      if (segments.length === 3 && segments[2] === "test-model") {
        requireMethod(req, ["POST"]);
        enforceProviderLimit(
          `provider-test:${auth.user.id}`,
          "Too many model tests.",
        );
        const body = parseBody(testModelSchema, await readJsonBody(req, 16_000));
        const result = await testProviderModel(auth.user.id, providerId, body.modelId);
        sendJson(res, 200, { result });
        return;
      }

      if (segments.length === 3 && segments[2] === "models") {
        requireMethod(req, ["GET"]);
        enforceProviderLimit(
          `provider-test:${auth.user.id}`,
          "Too many model catalog requests.",
        );
        const refresh =
          typeof req.query?.refresh === "string"
            ? req.query.refresh === "1" || req.query.refresh === "true"
            : false;
        const result = await discoverModels(auth.user.id, providerId, { refresh });
        sendJson(res, 200, result);
        return;
      }

      throw new ApiError(404, "not_found", "Provider route not found.");
    }

    if (segments.length === 1 && segments[0] === "chat") {
      requireMethod(req, ["POST"]);
      assertSameOrigin(req);
      const body = parseBody(chatSchema, await readJsonBody(req, 3_500_000));
      await handleChat(req, res, body);
      return;
    }

    throw new ApiError(404, "not_found", "API route not found.");
  } catch (caught) {
    // Vercel's platform body parser can reject malformed JSON before the
    // handler runs. Treat that as a client error, not a server fault.
    const error =
      caught instanceof Error && /^invalid json$/i.test(caught.message.trim())
        ? new ApiError(400, "invalid_json", "Request body must be valid JSON.")
        : caught;

    if (res.headersSent) {
      safeLog("error", "API error after response started", {
        requestId,
        message: redactSecrets(error instanceof Error ? error.message : "Unknown"),
      });
      if (!res.writableEnded) res.end();
      return;
    }
    if (error instanceof ApiError) {
      if (error.retryAfterSeconds) {
        res.setHeader("Retry-After", String(error.retryAfterSeconds));
      }
      safeLog(
        error.status >= 500 ? "error" : "info",
        "API request rejected",
        { requestId, code: error.code, status: error.status },
      );
    } else {
      safeLog("error", "Unhandled API error", {
        requestId,
        message: redactSecrets(error instanceof Error ? error.message : "Unknown"),
      });
    }
    sendError(res, error, requestId);
  }
}
