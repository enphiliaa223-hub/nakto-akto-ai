const required = [
  "SUPABASE_URL",
  "SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "OWNER_USER_ID",
  "CREDENTIAL_ENCRYPTION_KEY",
] as const;

export type ServerEnv = {
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
  OWNER_USER_ID: string;
  CREDENTIAL_ENCRYPTION_KEY: string;
  APP_ORIGIN: string;
};

export function readEnv(): ServerEnv {
  const values = {
    SUPABASE_URL: process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? "",
    SUPABASE_ANON_KEY:
      process.env.SUPABASE_ANON_KEY ?? process.env.VITE_SUPABASE_ANON_KEY ?? "",
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY ?? "",
    OWNER_USER_ID: process.env.OWNER_USER_ID ?? "",
    CREDENTIAL_ENCRYPTION_KEY: process.env.CREDENTIAL_ENCRYPTION_KEY ?? "",
    APP_ORIGIN: process.env.APP_ORIGIN ?? "",
  };

  const missing = required.filter((key) => !values[key]);
  if (missing.length > 0) {
    throw new Error(`Server configuration is incomplete: ${missing.join(", ")}`);
  }

  return values;
}

export function getMissingEnv(): string[] {
  return required.filter((key) => {
    const fallback =
      key === "SUPABASE_URL" ? process.env.VITE_SUPABASE_URL : undefined;
    const anonFallback =
      key === "SUPABASE_ANON_KEY" ? process.env.VITE_SUPABASE_ANON_KEY : undefined;
    return !process.env[key] && !fallback && !anonFallback;
  });
}

