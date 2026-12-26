import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { appConfig } from "./config";

export const supabase: SupabaseClient | null = appConfig.isConfigured
  ? createClient(appConfig.supabaseUrl, appConfig.supabaseAnonKey, {
      auth: {
        // The long-lived credential is the HttpOnly AKTO session cookie.
        // Supabase tokens are held in memory for RLS queries only.
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
      global: {
        headers: { "X-Client-Info": "akto-ai-web" },
      },
    })
  : null;

export function requireSupabase(): SupabaseClient {
  if (!supabase) {
    throw new Error("Supabase is not configured.");
  }
  return supabase;
}
