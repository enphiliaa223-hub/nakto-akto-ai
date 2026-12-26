import type { AuthSessionPayload } from "../../shared/types";
import { ApiClientError } from "./errors";
import { requireSupabase, supabase } from "./supabase";

/**
 * Session tokens live in memory only. The long-lived credential is an opaque
 * HttpOnly cookie issued by /api/auth/login; it is never readable from
 * JavaScript. Nothing here writes credentials or tokens to browser storage.
 */
let tokens: AuthSessionPayload | null = null;
let refreshPromise: Promise<AuthSessionPayload | null> | null = null;
let restorePromise: Promise<AuthSessionPayload | null> | null = null;
const listeners = new Set<(payload: AuthSessionPayload | null) => void>();

function notify(payload: AuthSessionPayload | null): void {
  for (const listener of listeners) listener(payload);
}

export function subscribeSession(
  listener: (payload: AuthSessionPayload | null) => void,
): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getSessionTokens(): AuthSessionPayload | null {
  return tokens;
}

export function getAccessTokenSync(): string | null {
  return tokens?.accessToken ?? null;
}

async function parseErrorResponse(response: Response): Promise<ApiClientError> {
  let payload: {
    error?: { code?: string; message?: string; retryable?: boolean; requestId?: string };
  } = {};
  try {
    payload = (await response.json()) as typeof payload;
  } catch {
    // Non-JSON error body.
  }

  const fallback =
    response.status === 401
      ? "Incorrect password."
      : response.status === 429
        ? "Too many attempts. Wait a few minutes and try again."
        : "The request could not be completed.";

  return new ApiClientError(payload.error?.message || fallback, {
    code: payload.error?.code,
    status: response.status,
    retryable: payload.error?.retryable,
    requestId: payload.error?.requestId,
  });
}

function networkError(): ApiClientError {
  return new ApiClientError(
    "Could not reach the AKTO server. Check your connection and try again.",
    { code: "network_error", retryable: true },
  );
}

async function request(
  path: string,
  init: RequestInit,
): Promise<Response> {
  try {
    return await fetch(path, {
      ...init,
      credentials: "include",
      headers: {
        Accept: "application/json",
        "X-AKTO-Request": "1",
        ...(init.body ? { "Content-Type": "application/json" } : {}),
        ...init.headers,
      },
    });
  } catch {
    throw networkError();
  }
}

export async function applySession(payload: AuthSessionPayload): Promise<void> {
  tokens = payload;
  const client = requireSupabase();
  const { error } = await client.auth.setSession({
    access_token: payload.accessToken,
    refresh_token: payload.refreshToken,
  });

  if (error) {
    tokens = null;
    throw new ApiClientError(
      "Your session could not be restored. Sign in again.",
      { code: "invalid_session", status: 401 },
    );
  }

  notify(payload);
}

export async function login(password: string): Promise<AuthSessionPayload> {
  const response = await request("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ password }),
  });

  if (!response.ok) throw await parseErrorResponse(response);
  const payload = (await response.json()) as AuthSessionPayload;
  await applySession(payload);
  return payload;
}

/** Restores the in-memory session from the HttpOnly cookie. */
export async function restoreSession(): Promise<AuthSessionPayload | null> {
  if (restorePromise) return restorePromise;

  restorePromise = (async () => {
    const response = await request("/api/auth/session", { method: "GET" });
    if (response.status === 401 || response.status === 503) {
      clearLocalSession();
      return null;
    }
    if (!response.ok) throw await parseErrorResponse(response);

    const payload = (await response.json()) as AuthSessionPayload;
    await applySession(payload);
    return payload;
  })().finally(() => {
    restorePromise = null;
  });

  return restorePromise;
}

export async function refreshSession(): Promise<AuthSessionPayload | null> {
  if (refreshPromise) return refreshPromise;

  refreshPromise = (async () => {
    const response = await request("/api/auth/session", { method: "GET" });
    if (response.status === 401 || response.status === 503) {
      clearLocalSession();
      return null;
    }
    if (!response.ok) throw await parseErrorResponse(response);

    const payload = (await response.json()) as AuthSessionPayload;
    await applySession(payload);
    return payload;
  })().finally(() => {
    refreshPromise = null;
  });

  return refreshPromise;
}

export async function ensureAccessToken(): Promise<string> {
  if (!tokens) {
    throw new ApiClientError("Your session has expired. Sign in again.", {
      code: "unauthenticated",
      status: 401,
    });
  }

  if (tokens.expiresAt - Date.now() > 30_000) {
    return tokens.accessToken;
  }

  const refreshed = await refreshSession();
  if (!refreshed) {
    throw new ApiClientError("Your session has expired. Sign in again.", {
      code: "unauthenticated",
      status: 401,
    });
  }
  return refreshed.accessToken;
}

export function clearLocalSession(): void {
  tokens = null;
  if (supabase) {
    void supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
  }
  notify(null);
}

export async function logout(): Promise<void> {
  try {
    await request("/api/auth/logout", { method: "POST" });
  } catch {
    // Local state is still cleared if the network is unavailable.
  }
  clearLocalSession();
}

export async function logoutEverywhere(): Promise<void> {
  const token = await ensureAccessToken();
  const response = await request("/api/auth/logout-all", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok && response.status !== 401) {
    throw await parseErrorResponse(response);
  }
  clearLocalSession();
}

export async function changePassword(
  currentPassword: string,
  newPassword: string,
  verification: string,
): Promise<void> {
  const token = await ensureAccessToken();
  const response = await request("/api/auth/password", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({ currentPassword, newPassword, verification }),
  });
  if (!response.ok) throw await parseErrorResponse(response);
  clearLocalSession();
}

export async function setVerificationAnswer(
  currentPassword: string,
  answer: string,
  currentAnswer?: string,
): Promise<void> {
  const token = await ensureAccessToken();
  const response = await request("/api/auth/verification", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({ currentPassword, answer, currentAnswer }),
  });
  if (!response.ok) throw await parseErrorResponse(response);
}
