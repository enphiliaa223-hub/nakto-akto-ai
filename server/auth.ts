import { createHash, randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { VercelRequest, VercelResponse } from "@vercel/node";
import type { AuthSessionPayload, OwnerIdentity } from "../shared/types.js";
import {
  decryptValue,
  encryptValue,
  INTERNAL_PASSWORD_AAD,
  SESSION_TOKEN_AAD,
} from "./crypto.js";
import { getMissingEnv, readEnv } from "./env.js";
import { ApiError } from "./errors.js";
import {
  burnPasswordCheck,
  hashPassword,
  validatePassword,
  verifyPassword,
} from "./password.js";
import { checkRateLimit } from "./rate-limit.js";
import { safeLog } from "./redact.js";
import { getAdminClient, getAnonClient, type AuthenticatedRequest } from "./supabase.js";
import { normalizeVerificationAnswer } from "./verification.js";

export const SESSION_COOKIE = "akto_session";
const HOST_SESSION_COOKIE = "__Host-akto_session";
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_IP_LIMIT = 8;
const LOGIN_GLOBAL_LIMIT = 200;
const PASSWORD_CHANGE_LIMIT = 5;
const SENSITIVE_DAILY_LIMIT = 15;
const SENSITIVE_ATTEMPT_PREFIX = "pw:";
const ATTEMPT_RETENTION_MS = 24 * 60 * 60 * 1000;
const REFRESH_MARGIN_MS = 2 * 60 * 1000;

let lastPrune = 0;

interface OwnerCredentialRow {
  user_id: string;
  password_hash: string;
  internal_password_encrypted: string;
  verification_hash: string | null;
}

interface OwnerSessionRow {
  id: string;
  user_id: string;
  access_token_encrypted: string;
  refresh_token_encrypted: string;
  access_expires_at: string;
  expires_at: string;
  revoked_at: string | null;
}

function headerValue(req: VercelRequest, name: string): string | undefined {
  const raw = req.headers[name];
  if (Array.isArray(raw)) return raw[0];
  return raw;
}

export function parseCookies(header: string | undefined): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!header) return cookies;

  for (const part of header.split(";")) {
    const separator = part.indexOf("=");
    if (separator === -1) continue;
    const name = part.slice(0, separator).trim();
    if (!name) continue;
    let value = part.slice(separator + 1).trim();
    try {
      value = decodeURIComponent(value);
    } catch {
      // Keep the raw value if it is not valid percent-encoding.
    }
    cookies[name] = value;
  }
  return cookies;
}

export function readSessionToken(req: VercelRequest): string | null {
  const cookies = parseCookies(headerValue(req, "cookie"));
  const hostToken = cookies[HOST_SESSION_COOKIE];
  if (hostToken) return hostToken;

  // Secure deployments never read the legacy, non-__Host- cookie. That makes
  // logout definitive even if an old cookie is still sitting in the browser.
  if (requestIsSecure(req)) return null;
  return cookies[SESSION_COOKIE] ?? null;
}

export function requestIsSecure(req: VercelRequest): boolean {
  const forwarded = headerValue(req, "x-forwarded-proto")?.split(",")[0]?.trim();
  if (forwarded === "https") return true;
  if (process.env.VERCEL === "1") return true;
  if (process.env.NODE_ENV === "production") return true;
  return (process.env.APP_ORIGIN ?? "").startsWith("https://");
}

export function serializeSessionCookie(token: string, secure: boolean): string {
  const attributes = [
    `${secure ? HOST_SESSION_COOKIE : SESSION_COOKIE}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Strict",
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
  ];
  if (secure) attributes.push("Secure");
  return attributes.join("; ");
}

export function serializeClearedSessionCookie(secure: boolean): string {
  const attributes = [
    `${secure ? HOST_SESSION_COOKIE : SESSION_COOKIE}=`,
    "Path=/",
    "HttpOnly",
    "SameSite=Strict",
    "Max-Age=0",
    "Expires=Thu, 01 Jan 1970 00:00:00 GMT",
  ];
  if (secure) attributes.push("Secure");
  return attributes.join("; ");
}

/**
 * Cookie-backed endpoints require a same-origin Origin. Mutating endpoints also
 * require the X-AKTO-Request header, which blocks cross-site form posts. The
 * data APIs use Bearer tokens instead of cookies, so they are not CSRF-able.
 */
export function assertSameOrigin(req: VercelRequest): void {
  const origin = headerValue(req, "origin");
  if (!origin) return;

  const host = headerValue(req, "x-forwarded-host") ?? headerValue(req, "host");
  const allowed = new Set<string>();
  const configuredOrigin = (process.env.APP_ORIGIN ?? "").trim();
  if (configuredOrigin) allowed.add(configuredOrigin.replace(/\/+$/, ""));
  if (host) {
    allowed.add(`https://${host}`);
    allowed.add(`http://${host}`);
  }

  if (!allowed.has(origin.replace(/\/+$/, ""))) {
    throw new ApiError(403, "invalid_origin", "Request origin is not allowed.");
  }
}

export function requireRequestHeader(req: VercelRequest): void {
  if (headerValue(req, "x-akto-request") !== "1") {
    throw new ApiError(403, "invalid_request", "Request verification failed.");
  }
}

export function clientAddress(req: VercelRequest): string {
  // Vercel overwrites x-real-ip with the edge-observed client address. Prefer
  // it over x-forwarded-for, which is a list some proxies append to.
  const realIp = headerValue(req, "x-real-ip")?.trim();
  if (realIp) return realIp.slice(0, 100);

  const forwarded = headerValue(req, "x-forwarded-for")
    ?.split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  return (
    forwarded?.[0]?.slice(0, 100) ||
    req.socket?.remoteAddress ||
    "unknown"
  );
}

export function hashClientAddress(address: string): string {
  return createHash("sha256").update(`akto-login|${address}`).digest("hex");
}

export function accessTokenExpiryMs(token: string): number | null {
  const payloadPart = token.split(".")[1];
  if (!payloadPart) return null;
  try {
    const payload = JSON.parse(
      Buffer.from(payloadPart, "base64url").toString("utf8"),
    ) as { exp?: unknown };
    return typeof payload.exp === "number" ? payload.exp * 1000 : null;
  } catch {
    return null;
  }
}

function rateLimited(seconds: number): ApiError {
  return new ApiError(
    429,
    "rate_limited",
    "Too many sign-in attempts. Wait a few minutes and try again.",
    true,
    Math.max(1, seconds),
  );
}

function authNotConfigured(): ApiError {
  return new ApiError(
    503,
    "auth_not_configured",
    "Password sign-in is not configured for this deployment. Run the owner provisioning script.",
  );
}

function authUnavailable(): ApiError {
  return new ApiError(
    502,
    "auth_unavailable",
    "Sign-in is temporarily unavailable. Try again shortly.",
    true,
  );
}

async function maybePruneAttempts(admin: SupabaseClient): Promise<void> {
  const now = Date.now();
  if (now - lastPrune < 10 * 60 * 1000) return;
  lastPrune = now;
  const cutoff = new Date(now - ATTEMPT_RETENTION_MS).toISOString();
  const { error } = await admin
    .from("login_attempts")
    .delete()
    .lt("attempted_at", cutoff);
  if (error) {
    safeLog("warn", "Could not prune login attempts", { code: error.code });
  }
}

async function countRecentFailures(
  admin: SupabaseClient,
  ipHash: string,
  since: string,
): Promise<{ ip: number; global: number }> {
  const [ipResult, globalResult] = await Promise.all([
    admin
      .from("login_attempts")
      .select("id", { head: true, count: "exact" })
      .eq("ip_hash", ipHash)
      .eq("succeeded", false)
      .gte("attempted_at", since),
    admin
      .from("login_attempts")
      .select("id", { head: true, count: "exact" })
      .eq("succeeded", false)
      .not("ip_hash", "like", `${SENSITIVE_ATTEMPT_PREFIX}*`)
      .not("ip_hash", "like", "guest-%")
      .gte("attempted_at", since),
  ]);

  if (ipResult.error || globalResult.error) {
    safeLog("error", "Failed to read login throttling state", {
      code: ipResult.error?.code ?? globalResult.error?.code,
    });
    throw new ApiError(
      503,
      "auth_unavailable",
      "Sign-in is temporarily unavailable. Try again shortly.",
      true,
    );
  }

  return { ip: ipResult.count ?? 0, global: globalResult.count ?? 0 };
}

async function enforceLoginThrottle(
  admin: SupabaseClient,
  ipHash: string,
): Promise<void> {
  const memory = checkRateLimit(`login:${ipHash}`, LOGIN_IP_LIMIT, LOGIN_WINDOW_MS);
  if (!memory.allowed) throw rateLimited(memory.retryAfterSeconds);

  const since = new Date(Date.now() - LOGIN_WINDOW_MS).toISOString();
  const failures = await countRecentFailures(admin, ipHash, since);
  if (failures.ip >= LOGIN_IP_LIMIT || failures.global >= LOGIN_GLOBAL_LIMIT) {
    throw rateLimited(LOGIN_WINDOW_MS / 1000);
  }
}

async function recordAttempt(
  admin: SupabaseClient,
  ipHash: string,
  succeeded: boolean,
): Promise<void> {
  const { error } = await admin
    .from("login_attempts")
    .insert({ ip_hash: ipHash, succeeded });
  if (error) {
    safeLog("warn", "Could not record a login attempt", { code: error.code });
  }
  void maybePruneAttempts(admin);
}

/**
 * Password changes and verification answers are rate-limited in the database,
 * not only in process memory. Serverless instances do not share memory, so an
 * in-memory bucket alone would let an attacker parallelize guesses across
 * instances (the birth-date answer has low entropy).
 *
 * The existing server-only login_attempts table is reused with a `pw:` key
 * prefix. Login throttling excludes those rows from its global counter.
 */
function sensitiveAttemptKey(ownerId: string): string {
  return `${SENSITIVE_ATTEMPT_PREFIX}${createHash("sha256")
    .update(`akto-password-change|${ownerId}`)
    .digest("hex")}`;
}

async function countSensitiveFailures(
  admin: SupabaseClient,
  key: string,
  since: string,
): Promise<number> {
  const { error, count } = await admin
    .from("login_attempts")
    .select("id", { head: true, count: "exact" })
    .eq("ip_hash", key)
    .eq("succeeded", false)
    .gte("attempted_at", since);

  if (error) {
    safeLog("error", "Failed to read password-change throttling state", {
      code: error.code,
    });
    throw authUnavailable();
  }
  return count ?? 0;
}

async function enforceSensitiveThrottle(
  admin: SupabaseClient,
  key: string,
): Promise<void> {
  const now = Date.now();
  const [recent, daily] = await Promise.all([
    countSensitiveFailures(admin, key, new Date(now - LOGIN_WINDOW_MS).toISOString()),
    countSensitiveFailures(admin, key, new Date(now - ATTEMPT_RETENTION_MS).toISOString()),
  ]);

  if (recent >= PASSWORD_CHANGE_LIMIT) {
    throw rateLimited(LOGIN_WINDOW_MS / 1000);
  }
  if (daily >= SENSITIVE_DAILY_LIMIT) {
    throw rateLimited(ATTEMPT_RETENTION_MS / 1000);
  }
}

async function recordSensitiveFailure(
  admin: SupabaseClient,
  key: string,
): Promise<void> {
  const { error } = await admin
    .from("login_attempts")
    .insert({ ip_hash: key, succeeded: false });
  if (error) {
    safeLog("warn", "Could not record a password-change attempt", {
      code: error.code,
    });
  }
  void maybePruneAttempts(admin);
}

async function ownerIdentity(userId: string): Promise<OwnerIdentity> {
  const admin = getAdminClient();
  const { data } = await admin
    .from("profiles")
    .select("display_name,created_at")
    .eq("user_id", userId)
    .maybeSingle();

  const row = data as { display_name?: string; created_at?: string } | null;

  // `verification_hash` is an additive column. A missing column simply means
  // the birth-date gate has not been activated yet.
  const { data: credentials } = await admin
    .from("owner_credentials")
    .select("verification_hash")
    .eq("user_id", userId)
    .maybeSingle();

  const credentialRow = credentials as { verification_hash?: string | null } | null;

  return {
    id: userId,
    displayName: row?.display_name || "Owner",
    createdAt: row?.created_at ?? null,
    verificationConfigured: Boolean(credentialRow?.verification_hash),
  };
}

async function getCredentials(
  admin: SupabaseClient,
  ownerId: string,
): Promise<OwnerCredentialRow | null> {
  let result = await admin
    .from("owner_credentials")
    .select("user_id,password_hash,internal_password_encrypted,verification_hash")
    .eq("user_id", ownerId)
    .maybeSingle();

  // `verification_hash` is additive. Until its migration is applied, keep
  // login working with the original columns and no second factor.
  if (result.error?.code === "42703") {
    const fallback = await admin
      .from("owner_credentials")
      .select("user_id,password_hash,internal_password_encrypted")
      .eq("user_id", ownerId)
      .maybeSingle();
    result = fallback as unknown as typeof result;
  }

  if (result.error) {
    safeLog("error", "Could not read the owner password verifier", {
      code: result.error.code,
    });
    throw authNotConfigured();
  }
  return (result.data as OwnerCredentialRow | null) ?? null;
}

async function createSupabaseSession(
  credentials: OwnerCredentialRow,
): Promise<{
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
}> {
  const env = readEnv();
  const admin = getAdminClient();

  let internalPassword: string;
  try {
    internalPassword = decryptValue(
      credentials.internal_password_encrypted,
      env.CREDENTIAL_ENCRYPTION_KEY,
      INTERNAL_PASSWORD_AAD,
    );
  } catch {
    safeLog("error", "Could not decrypt the internal Supabase credential");
    throw authNotConfigured();
  }

  const { data: userData, error: userError } = await admin.auth.admin.getUserById(
    env.OWNER_USER_ID,
  );
  if (userError || !userData.user?.email) {
    safeLog("error", "Could not load the owner auth user", {
      code: userError?.code ?? "missing_email",
    });
    throw authUnavailable();
  }

  const anon = getAnonClient();
  const { data, error } = await anon.auth.signInWithPassword({
    email: userData.user.email,
    password: internalPassword,
  });

  if (error || !data.session) {
    safeLog("error", "Internal Supabase sign-in failed", {
      code: error?.code ?? error?.name ?? "no_session",
    });
    throw authUnavailable();
  }

  const nowSeconds = Math.floor(Date.now() / 1000);
  return {
    accessToken: data.session.access_token,
    refreshToken: data.session.refresh_token,
    expiresAt:
      (data.session.expires_at ?? nowSeconds + (data.session.expires_in ?? 3600)) *
      1000,
  };
}

function toPayload(
  tokens: { accessToken: string; refreshToken: string; expiresAt: number },
  user: OwnerIdentity,
): AuthSessionPayload {
  return {
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken,
    expiresAt: tokens.expiresAt,
    user,
  };
}

export async function loginWithPassword(
  req: VercelRequest,
  res: VercelResponse,
  password: string,
): Promise<AuthSessionPayload> {
  if (getMissingEnv().length > 0) {
    throw new ApiError(
      503,
      "not_configured",
      "This deployment is not fully configured yet.",
    );
  }

  const env = readEnv();
  const admin = getAdminClient();
  const ipHash = hashClientAddress(clientAddress(req));

  await enforceLoginThrottle(admin, ipHash);

  const credentials = await getCredentials(admin, env.OWNER_USER_ID);
  if (!credentials) {
    await burnPasswordCheck(password);
    throw authNotConfigured();
  }

  const valid = await verifyPassword(password, credentials.password_hash);
  if (!valid) {
    await recordAttempt(admin, ipHash, false);
    // Keep the failure path deliberately uniform and slow.
    await new Promise((resolve) => setTimeout(resolve, 350));
    throw new ApiError(401, "invalid_credentials", "Incorrect password.");
  }

  const tokens = await createSupabaseSession(credentials);
  await recordAttempt(admin, ipHash, true);

  const sessionToken = randomBytes(32).toString("base64url");
  const sessionId = createHash("sha256").update(sessionToken).digest("hex");
  const now = Date.now();
  const accessExpiresAt = accessTokenExpiryMs(tokens.accessToken) ?? tokens.expiresAt;

  const { error } = await admin.from("owner_sessions").insert({
    id: sessionId,
    user_id: env.OWNER_USER_ID,
    access_token_encrypted: encryptValue(
      tokens.accessToken,
      env.CREDENTIAL_ENCRYPTION_KEY,
      SESSION_TOKEN_AAD,
    ),
    refresh_token_encrypted: encryptValue(
      tokens.refreshToken,
      env.CREDENTIAL_ENCRYPTION_KEY,
      SESSION_TOKEN_AAD,
    ),
    access_expires_at: new Date(accessExpiresAt).toISOString(),
    expires_at: new Date(now + SESSION_TTL_MS).toISOString(),
  });

  if (error) {
    safeLog("error", "Could not persist the owner session", { code: error.code });
    throw authUnavailable();
  }

  res.setHeader("Set-Cookie", serializeSessionCookie(sessionToken, requestIsSecure(req)));
  return toPayload(tokens, await ownerIdentity(env.OWNER_USER_ID));
}

async function revokeSessionRow(admin: SupabaseClient, id: string): Promise<void> {
  await admin.from("owner_sessions").delete().eq("id", id);
}

export async function restoreSession(
  req: VercelRequest,
  res: VercelResponse,
): Promise<AuthSessionPayload> {
  if (getMissingEnv().length > 0) {
    throw new ApiError(
      503,
      "not_configured",
      "This deployment is not fully configured yet.",
    );
  }

  const token = readSessionToken(req);
  if (!token) {
    throw new ApiError(401, "no_session", "Sign in to continue.");
  }

  const env = readEnv();
  const admin = getAdminClient();
  const id = createHash("sha256").update(token).digest("hex");

  const { data, error } = await admin
    .from("owner_sessions")
    .select(
      "id,user_id,access_token_encrypted,refresh_token_encrypted,access_expires_at,expires_at,revoked_at",
    )
    .eq("id", id)
    .maybeSingle();

  if (error) {
    safeLog("error", "Could not read the owner session", { code: error.code });
    throw authUnavailable();
  }

  const row = data as OwnerSessionRow | null;
  if (
    !row ||
    row.user_id !== env.OWNER_USER_ID ||
    row.revoked_at ||
    new Date(row.expires_at).getTime() <= Date.now()
  ) {
    if (row) await revokeSessionRow(admin, id);
    res.setHeader("Set-Cookie", serializeClearedSessionCookie(requestIsSecure(req)));
    throw new ApiError(401, "session_expired", "Your session has expired. Sign in again.");
  }

  let accessToken: string;
  let refreshToken: string;
  let accessExpiresAt = new Date(row.access_expires_at).getTime();

  try {
    accessToken = decryptValue(
      row.access_token_encrypted,
      env.CREDENTIAL_ENCRYPTION_KEY,
      SESSION_TOKEN_AAD,
    );
    refreshToken = decryptValue(
      row.refresh_token_encrypted,
      env.CREDENTIAL_ENCRYPTION_KEY,
      SESSION_TOKEN_AAD,
    );
  } catch {
    await revokeSessionRow(admin, id);
    res.setHeader("Set-Cookie", serializeClearedSessionCookie(requestIsSecure(req)));
    throw new ApiError(401, "session_expired", "Your session has expired. Sign in again.");
  }

  if (accessExpiresAt - Date.now() <= REFRESH_MARGIN_MS) {
    const anon = getAnonClient();
    const { data: refreshed, error: refreshError } = await anon.auth.refreshSession({
      refresh_token: refreshToken,
    });

    if (refreshError || !refreshed.session) {
      // Another request may have rotated this session concurrently. Re-read
      // before invalidating the browser cookie.
      const { data: latestData } = await admin
        .from("owner_sessions")
        .select("access_token_encrypted,refresh_token_encrypted,access_expires_at")
        .eq("id", id)
        .maybeSingle();
      const latest = latestData as {
        access_token_encrypted: string;
        refresh_token_encrypted: string;
        access_expires_at: string;
      } | null;

      if (latest && latest.access_token_encrypted !== row.access_token_encrypted) {
        try {
          accessToken = decryptValue(
            latest.access_token_encrypted,
            env.CREDENTIAL_ENCRYPTION_KEY,
            SESSION_TOKEN_AAD,
          );
          refreshToken = decryptValue(
            latest.refresh_token_encrypted,
            env.CREDENTIAL_ENCRYPTION_KEY,
            SESSION_TOKEN_AAD,
          );
          accessExpiresAt = new Date(latest.access_expires_at).getTime();
        } catch {
          await revokeSessionRow(admin, id);
          res.setHeader(
            "Set-Cookie",
            serializeClearedSessionCookie(requestIsSecure(req)),
          );
          throw new ApiError(
            401,
            "session_expired",
            "Your session has expired. Sign in again.",
          );
        }
      } else {
        await revokeSessionRow(admin, id);
        res.setHeader("Set-Cookie", serializeClearedSessionCookie(requestIsSecure(req)));
        throw new ApiError(
          401,
          "session_expired",
          "Your session has expired. Sign in again.",
        );
      }
    } else {
      accessToken = refreshed.session.access_token;
      refreshToken = refreshed.session.refresh_token;
      accessExpiresAt =
        (refreshed.session.expires_at ?? Math.floor(Date.now() / 1000) + 3600) *
        1000;

      const { error: updateError } = await admin
        .from("owner_sessions")
        .update({
          access_token_encrypted: encryptValue(
            accessToken,
            env.CREDENTIAL_ENCRYPTION_KEY,
            SESSION_TOKEN_AAD,
          ),
          refresh_token_encrypted: encryptValue(
            refreshToken,
            env.CREDENTIAL_ENCRYPTION_KEY,
            SESSION_TOKEN_AAD,
          ),
          access_expires_at: new Date(accessExpiresAt).toISOString(),
          last_used_at: new Date().toISOString(),
        })
        .eq("id", id);

      if (updateError) {
        safeLog("warn", "Could not update a rotated owner session", {
          code: updateError.code,
        });
      }
    }
  } else {
    await admin
      .from("owner_sessions")
      .update({ last_used_at: new Date().toISOString() })
      .eq("id", id);
  }

  return toPayload(
    { accessToken, refreshToken, expiresAt: accessExpiresAt },
    await ownerIdentity(env.OWNER_USER_ID),
  );
}

export async function logout(
  req: VercelRequest,
  res: VercelResponse,
): Promise<void> {
  const token = readSessionToken(req);
  if (token) {
    const id = createHash("sha256").update(token).digest("hex");
    const { error } = await getAdminClient()
      .from("owner_sessions")
      .delete()
      .eq("id", id);
    if (error) {
      safeLog("warn", "Could not delete the owner session", { code: error.code });
    }
  }
  res.setHeader("Set-Cookie", serializeClearedSessionCookie(requestIsSecure(req)));
}

export async function logoutEverywhere(
  req: VercelRequest,
  auth: AuthenticatedRequest,
  res: VercelResponse,
): Promise<void> {
  const admin = getAdminClient();
  await admin.from("owner_sessions").delete().eq("user_id", auth.user.id);

  try {
    await admin.auth.admin.signOut(auth.accessToken, "global");
  } catch {
    // Access tokens remain valid until expiry; the opaque session is gone.
  }

  res.setHeader("Set-Cookie", serializeClearedSessionCookie(requestIsSecure(req)));
}

/**
 * Resolves the owner from the HttpOnly session cookie only.
 *
 * Browsers cannot attach an Authorization header to <img> requests, so the
 * background image route needs a cookie-only check. It validates the same
 * server-side session row and never returns tokens.
 */
export async function cookieSessionOwnerId(
  req: VercelRequest,
): Promise<string> {
  const token = readSessionToken(req);
  if (!token) throw new ApiError(401, "no_session", "Sign in to continue.");

  const env = readEnv();
  const admin = getAdminClient();
  const id = createHash("sha256").update(token).digest("hex");

  const { data, error } = await admin
    .from("owner_sessions")
    .select("user_id,expires_at,revoked_at")
    .eq("id", id)
    .maybeSingle();

  if (error) {
    safeLog("error", "Could not read the owner session", { code: error.code });
    throw authUnavailable();
  }

  const row = data as {
    user_id: string;
    expires_at: string;
    revoked_at: string | null;
  } | null;

  if (
    !row ||
    row.user_id !== env.OWNER_USER_ID ||
    row.revoked_at ||
    new Date(row.expires_at).getTime() <= Date.now()
  ) {
    throw new ApiError(401, "session_expired", "Your session has expired. Sign in again.");
  }

  return row.user_id;
}

export async function changePassword(
  req: VercelRequest,
  auth: AuthenticatedRequest,
  res: VercelResponse,
  currentPassword: string,
  newPassword: string,
  verificationAnswer?: string,
): Promise<void> {
  const env = readEnv();
  const admin = getAdminClient();
  const limit = checkRateLimit(
    `password-change:${auth.user.id}`,
    PASSWORD_CHANGE_LIMIT,
    LOGIN_WINDOW_MS,
  );
  if (!limit.allowed) throw rateLimited(limit.retryAfterSeconds);

  const attemptKey = sensitiveAttemptKey(auth.user.id);
  await enforceSensitiveThrottle(admin, attemptKey);

  const validationError = validatePassword(newPassword);
  if (validationError) {
    throw new ApiError(400, "weak_password", validationError);
  }

  const credentials = await getCredentials(admin, env.OWNER_USER_ID);
  if (!credentials) throw authNotConfigured();

  const currentValid = await verifyPassword(
    currentPassword,
    credentials.password_hash,
  );
  if (!currentValid) {
    await recordSensitiveFailure(admin, attemptKey);
    throw new ApiError(401, "invalid_credentials", "Your current password is incorrect.");
  }

  if (credentials.verification_hash) {
    const normalized = normalizeVerificationAnswer(verificationAnswer);
    const verified =
      normalized !== null &&
      (await verifyPassword(normalized, credentials.verification_hash));
    if (!verified) {
      await recordSensitiveFailure(admin, attemptKey);
      // Same deliberate delay as a wrong password so the check cannot be used
      // as a fast oracle while the rate limiter is still under its threshold.
      await new Promise((resolve) => setTimeout(resolve, 350));
      throw new ApiError(
        403,
        "verification_failed",
        "The verification answer is incorrect.",
      );
    }
  } else {
    // The birth-date gate must be active before a password can be changed. This
    // blocks the bootstrap bypass where someone with only the password could
    // rotate the password and skip the second check.
    throw new ApiError(
      409,
      "verification_not_configured",
      "Set the birth-date verification answer in Settings → Account before changing the password.",
    );
  }

  const reused = await verifyPassword(newPassword, credentials.password_hash);
  if (reused) {
    throw new ApiError(
      400,
      "password_reused",
      "Choose a password you have not used here before.",
    );
  }

  // Keep the current internal Supabase password so a failed database write can
  // be compensated instead of leaving the owner locked out.
  let previousInternalPassword: string;
  try {
    previousInternalPassword = decryptValue(
      credentials.internal_password_encrypted,
      env.CREDENTIAL_ENCRYPTION_KEY,
      INTERNAL_PASSWORD_AAD,
    );
  } catch {
    safeLog("error", "Could not decrypt the current internal Supabase credential");
    throw authNotConfigured();
  }

  const passwordHash = await hashPassword(newPassword);
  const internalPassword = randomBytes(48).toString("base64url");
  const { error: authError } = await admin.auth.admin.updateUserById(
    env.OWNER_USER_ID,
    { password: internalPassword },
  );
  if (authError) {
    safeLog("error", "Could not rotate the internal Supabase password", {
      code: authError.code,
    });
    throw authUnavailable();
  }

  const { error: updateError } = await admin
    .from("owner_credentials")
    .update({
      password_hash: passwordHash,
      internal_password_encrypted: encryptValue(
        internalPassword,
        env.CREDENTIAL_ENCRYPTION_KEY,
        INTERNAL_PASSWORD_AAD,
      ),
      password_changed_at: new Date().toISOString(),
    })
    .eq("user_id", env.OWNER_USER_ID);

  if (updateError) {
    safeLog("error", "Could not store the new password verifier", {
      code: updateError.code,
    });
    const { error: restoreError } = await admin.auth.admin.updateUserById(
      env.OWNER_USER_ID,
      { password: previousInternalPassword },
    );
    if (restoreError) {
      safeLog("error", "Could not restore the internal Supabase credential", {
        code: restoreError.code,
      });
    }
    throw authUnavailable();
  }

  await admin.from("owner_sessions").delete().eq("user_id", env.OWNER_USER_ID);
  try {
    await admin.auth.admin.signOut(auth.accessToken, "global");
  } catch {
    // The opaque sessions are already revoked.
  }
  res.setHeader("Set-Cookie", serializeClearedSessionCookie(requestIsSecure(req)));
}

/**
 * Activates or rotates the birth-date verifier. The first activation requires
 * the current password. Rotating an existing verifier additionally requires
 * the previous answer, so a stolen session (or a password-only attacker after
 * activation) cannot silently replace the second factor.
 */
export async function setVerificationAnswer(
  auth: AuthenticatedRequest,
  currentPassword: string,
  answer: string,
  currentAnswer?: string,
): Promise<void> {
  const env = readEnv();
  const admin = getAdminClient();
  const limit = checkRateLimit(
    `verification-set:${auth.user.id}`,
    PASSWORD_CHANGE_LIMIT,
    LOGIN_WINDOW_MS,
  );
  if (!limit.allowed) throw rateLimited(limit.retryAfterSeconds);

  const attemptKey = sensitiveAttemptKey(auth.user.id);
  await enforceSensitiveThrottle(admin, attemptKey);

  const normalized = normalizeVerificationAnswer(answer);
  if (!normalized) {
    throw new ApiError(
      400,
      "invalid_verification_answer",
      "Use a valid date (YYYY-MM-DD or DD/MM/YYYY).",
    );
  }

  const credentials = await getCredentials(admin, env.OWNER_USER_ID);
  if (!credentials) throw authNotConfigured();

  const passwordValid = await verifyPassword(
    currentPassword,
    credentials.password_hash,
  );
  if (!passwordValid) {
    await recordSensitiveFailure(admin, attemptKey);
    throw new ApiError(401, "invalid_credentials", "Your current password is incorrect.");
  }

  if (credentials.verification_hash) {
    const previous = normalizeVerificationAnswer(currentAnswer);
    const verified =
      previous !== null &&
      (await verifyPassword(previous, credentials.verification_hash));
    if (!verified) {
      await recordSensitiveFailure(admin, attemptKey);
      await new Promise((resolve) => setTimeout(resolve, 350));
      throw new ApiError(
        403,
        "verification_failed",
        "The current verification answer is incorrect.",
      );
    }
  }

  const verificationHash = await hashPassword(normalized);
  const { error } = await admin
    .from("owner_credentials")
    .update({ verification_hash: verificationHash })
    .eq("user_id", env.OWNER_USER_ID);

  if (error) {
    if (error.code === "42703" || /verification_hash/.test(error.message ?? "")) {
      throw new ApiError(
        409,
        "verification_not_ready",
        "Run supabase/migrations/20261024000000_appearance_and_verification.sql in Supabase first.",
      );
    }
    safeLog("error", "Could not store the verification verifier", {
      code: error.code,
    });
    throw authUnavailable();
  }
}
