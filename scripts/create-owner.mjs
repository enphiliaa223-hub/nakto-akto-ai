import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { loadEnv } from "./lib/env.mjs";
import { validatePassword } from "./lib/password.mjs";
import { setOwnerPassword } from "./lib/owner-credentials.mjs";

loadEnv();

function fail(message) {
  console.error(`\n[owner:create] ${message}\n`);
  process.exit(1);
}

function parseArgs(argv) {
  const options = {
    email: process.env.OWNER_EMAIL ?? "",
    name: process.env.OWNER_DISPLAY_NAME ?? "",
    passwordStdin: false,
    writeEnv: false,
    help: false,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const separator = arg.indexOf("=");
    const flag = separator === -1 ? arg : arg.slice(0, separator);
    const inlineValue = separator === -1 ? undefined : arg.slice(separator + 1);
    const nextValue = () => {
      if (inlineValue !== undefined) return inlineValue;
      const value = argv[index + 1];
      if (!value || value.startsWith("--")) fail(`Missing value for ${flag}.`);
      index += 1;
      return value;
    };

    switch (flag) {
      case "--email":
        options.email = nextValue();
        break;
      case "--name":
        options.name = nextValue();
        break;
      case "--password":
        fail(
          "Do not pass the password as a command-line argument. " +
            "Use OWNER_PASSWORD in the environment or --password-stdin.",
        );
        break;
      case "--password-stdin":
        options.passwordStdin = true;
        break;
      case "--write-env":
        options.writeEnv = true;
        break;
      case "--update-password":
        // Kept for compatibility: the password is always (re)set by this script.
        break;
      case "--help":
      case "-h":
        options.help = true;
        break;
      default:
        fail(`Unknown argument: ${arg}`);
    }
  }

  return options;
}

function usage() {
  console.log(`
Usage: npm run owner:create -- --email <email> [options]

Creates (or locates) the internal Supabase auth user and provisions the AKTO
password verifier. The password is never printed, logged, or committed.

Options:
  --email <email>       Internal owner email (or OWNER_EMAIL). Never shown on
                        the AKTO login page.
  --name <name>         Display name (or OWNER_DISPLAY_NAME).
  --password-stdin      Read the AKTO password from standard input.
  --write-env           Write OWNER_USER_ID to .env.local.
  --help                Show this help.

The AKTO password is read from OWNER_PASSWORD unless --password-stdin is used.
It must be at least 12 characters and is stored only as a scrypt hash.

The script requires SUPABASE_URL (or VITE_SUPABASE_URL),
SUPABASE_SERVICE_ROLE_KEY, and CREDENTIAL_ENCRYPTION_KEY, and only works after
both SQL migrations have run.

Examples:
  set OWNER_PASSWORD in your shell, then:
    npm run owner:create -- --email owner@internal.example --write-env

  From a secret manager:
    get-secret | npm run owner:create -- --email owner@internal.example --password-stdin
`);
}

function resolveSetting(primary, fallback) {
  const value = (process.env[primary] ?? (fallback ? process.env[fallback] : ""))?.trim();
  if (!value) {
    fail(
      `Missing ${primary}${fallback ? ` (or ${fallback})` : ""}. ` +
        "Add it to .env.local or export it in the shell. See .env.example.",
    );
  }
  return value;
}

function setEnvValue(file, key, value) {
  const path = resolve(process.cwd(), file);
  const current = existsSync(path) ? readFileSync(path, "utf8") : "";
  const line = `${key}=${value}`;
  const pattern = new RegExp(`^\\s*${key}\\s*=.*$`, "m");

  const next = pattern.test(current)
    ? current.replace(pattern, line)
    : `${current.replace(/\s*$/, "")}${current.trim() ? "\n" : ""}${line}\n`;

  writeFileSync(path, next, "utf8");
  return path;
}

async function readPassword(options) {
  if (options.passwordStdin) {
    const chunks = [];
    for await (const chunk of process.stdin) chunks.push(chunk);
    return Buffer.concat(chunks).toString("utf8").replace(/\r?\n$/, "");
  }
  return process.env.OWNER_PASSWORD ?? "";
}

async function findUserByEmail(admin, email) {
  const target = email.toLowerCase();
  const perPage = 1000;

  for (let page = 1; page <= 20; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage });
    if (error) {
      throw new Error(`Could not list Supabase users: ${error.message}`);
    }
    const users = data?.users ?? [];
    const match = users.find((user) => user.email?.toLowerCase() === target);
    if (match) return match;
    if (users.length < perPage) return null;
  }

  throw new Error(
    "Could not scan every Supabase user (more than 20,000 accounts). Use the Supabase dashboard to find the owner id.",
  );
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    usage();
    return;
  }

  const email = options.email.trim().toLowerCase();
  if (!email) {
    usage();
    fail("An internal owner email is required (--email or OWNER_EMAIL).");
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    fail(`"${email}" does not look like a valid email address.`);
  }

  const password = await readPassword(options);
  const strengthError = validatePassword(password);
  if (strengthError) {
    fail(
      `The AKTO password is missing or too weak: ${strengthError}\n` +
        "Set OWNER_PASSWORD in the environment or use --password-stdin.",
    );
  }

  const supabaseUrl = resolveSetting("SUPABASE_URL", "VITE_SUPABASE_URL");
  const serviceRoleKey = resolveSetting("SUPABASE_SERVICE_ROLE_KEY");
  const encryptionKey = resolveSetting("CREDENTIAL_ENCRYPTION_KEY");

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
  });

  console.log(`[owner:create] Looking up the internal auth user ...`);
  let user = await findUserByEmail(admin, email);
  let created = false;

  if (!user) {
    const displayName = options.name.trim() || email.split("@")[0] || "Owner";
    // The Supabase password is random and discarded. It exists only so the
    // account can be created; sign-in uses the password verifier instead.
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password: randomBytes(48).toString("base64url"),
      email_confirm: true,
      user_metadata: { display_name: displayName },
    });

    if (error || !data.user) {
      fail(`Could not create the owner account: ${error?.message ?? "unknown error"}`);
    }

    user = data.user;
    created = true;
    console.log(`[owner:create] Created auth user ${user.id}.`);
  } else {
    console.log(`[owner:create] Found existing auth user ${user.id}.`);
    if (options.name.trim()) {
      const { error } = await admin.auth.admin.updateUserById(user.id, {
        user_metadata: { display_name: options.name.trim() },
      });
      if (error) {
        fail(`Could not update the display name: ${error.message}`);
      }
    }
  }

  const displayName =
    options.name.trim() || user.user_metadata?.display_name || email.split("@")[0] || "Owner";

  const { error: profileError } = await admin.from("profiles").upsert(
    { user_id: user.id, display_name: displayName },
    { onConflict: "user_id", ignoreDuplicates: true },
  );
  if (profileError) {
    fail(
      `Could not provision the profile: ${profileError.message}\n` +
        "Run supabase/migrations/20261022000000_initial_schema.sql first.",
    );
  }

  const { error: preferencesError } = await admin.from("user_preferences").upsert(
    { user_id: user.id },
    { onConflict: "user_id", ignoreDuplicates: true },
  );
  if (preferencesError) {
    fail(
      `Could not provision preferences: ${preferencesError.message}\n` +
        "Run supabase/migrations/20261022000000_initial_schema.sql first.",
    );
  }

  try {
    await setOwnerPassword(admin, {
      userId: user.id,
      password,
      encryptionKey,
    });
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
  }

  if (options.writeEnv) {
    const path = setEnvValue(".env.local", "OWNER_USER_ID", user.id);
    console.log(`[owner:create] Wrote OWNER_USER_ID to ${path}.`);
  }

  console.log(`
[owner:create] Owner account ready.
  User ID: ${user.id}
  Status:  ${created ? "created" : "existing"}
  Login:   password-only (no email on the sign-in page)
  Password: stored as a scrypt verifier; not printed

Next steps:
  1. Set OWNER_USER_ID=${user.id}
     in Vercel (Production/Preview) and in any other environment.
  2. Keep the AKTO password in a password manager.
  3. Sign in at /login with that password.
  4. Never commit .env.local or the service-role key.
`);
}

main().catch((error) => {
  fail(error instanceof Error ? error.message : String(error));
});
