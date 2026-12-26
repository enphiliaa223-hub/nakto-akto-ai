import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";
import type { VercelRequest } from "@vercel/node";
import { readEnv } from "./env.js";
import { ApiError } from "./errors.js";

let adminClient: SupabaseClient | null = null;
let anonClient: SupabaseClient | null = null;

export function getAdminClient(): SupabaseClient {
  if (adminClient) return adminClient;
  const env = readEnv();
  adminClient = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
    global: {
      headers: { "X-Client-Info": "akto-ai-server" },
    },
  });
  return adminClient;
}

export function getAnonClient(): SupabaseClient {
  if (anonClient) return anonClient;
  const env = readEnv();
  anonClient = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
    global: {
      headers: { "X-Client-Info": "akto-ai-server-auth" },
    },
  });
  return anonClient;
}

export function getUserClient(accessToken: string): SupabaseClient {
  const env = readEnv();
  return createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
    global: {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "X-Client-Info": "akto-ai-server-user",
      },
    },
  });
}

function readBearerToken(req: VercelRequest): string | null {
  const header = req.headers.authorization;
  if (!header || Array.isArray(header)) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match?.[1]?.trim() || null;
}

export interface AuthenticatedRequest {
  user: User;
  accessToken: string;
  isOwner: boolean;
}

export async function authenticate(req: VercelRequest): Promise<AuthenticatedRequest> {
  const token = readBearerToken(req);
  if (!token) {
    throw new ApiError(401, "unauthorized", "Authentication required.");
  }

  const env = readEnv();
  const admin = getAdminClient();
  const { data, error } = await admin.auth.getUser(token);

  if (error || !data.user) {
    throw new ApiError(401, "invalid_session", "Your session is invalid or has expired.");
  }

  return {
    user: data.user,
    accessToken: token,
    isOwner: data.user.id === env.OWNER_USER_ID,
  };
}

export async function requireOwner(req: VercelRequest): Promise<AuthenticatedRequest> {
  const auth = await authenticate(req);
  if (!auth.isOwner) {
    throw new ApiError(
      403,
      "forbidden",
      "This workspace is private. Your account is not authorized.",
    );
  }
  return auth;
}
