const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL ?? "").trim();
const supabaseAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? "").trim();

export const appConfig = {
  supabaseUrl,
  supabaseAnonKey,
  version: import.meta.env.VITE_APP_VERSION ?? "1.0.0",
  isConfigured: Boolean(supabaseUrl && supabaseAnonKey),
};

export const PROVIDER_LABELS = {
  openrouter: "OpenRouter",
  openai: "OpenAI",
  "openai-compatible": "OpenAI-compatible",
  anthropic: "Anthropic",
  google: "Google Gemini",
} as const;
