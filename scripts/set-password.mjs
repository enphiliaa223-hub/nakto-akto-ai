#!/usr/bin/env node
/**
 * Rotate the AKTO owner password.
 *
 * The password is read from OWNER_PASSWORD or standard input. It is never
 * printed, logged, passed as an argument, or written to the repository.
 *
 * Usage:
 *   OWNER_PASSWORD='...' npm run password:set
 *   secret-tool lookup akto owner | npm run password:set -- --password-stdin
 */
import { createClient } from "@supabase/supabase-js";
import { loadEnv } from "./lib/env.mjs";
import { validatePassword } from "./lib/password.mjs";
import { setOwnerPassword } from "./lib/owner-credentials.mjs";

loadEnv();

function fail(message) {
  console.error(`\n[password:set] ${message}\n`);
  process.exit(1);
}

function parseArgs(argv) {
  const options = { passwordStdin: false, help: false };
  for (const arg of argv) {
    if (arg === "--password-stdin") options.passwordStdin = true;
    else if (arg === "--help" || arg === "-h") options.help = true;
    else if (arg === "--password" || arg.startsWith("--password=")) {
      fail(
        "Do not pass the password as a command-line argument. " +
          "Use OWNER_PASSWORD or --password-stdin.",
      );
    } else {
      fail(`Unknown argument: ${arg}`);
    }
  }
  return options;
}

function requireSetting(name, fallback) {
  const value = (process.env[name] ?? (fallback ? process.env[fallback] : ""))?.trim();
  if (!value) {
    fail(`Missing ${name}. Add it to .env.local or export it in the shell.`);
  }
  return value;
}

async function readPassword(options) {
  if (options.passwordStdin) {
    const chunks = [];
    for await (const chunk of process.stdin) chunks.push(chunk);
    return Buffer.concat(chunks).toString("utf8").replace(/\r?\n$/, "");
  }
  return process.env.OWNER_PASSWORD ?? "";
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log(`
Usage: npm run password:set [--password-stdin]

Reads the new AKTO password from OWNER_PASSWORD or standard input. The password
must be at least 12 characters. All existing sessions are revoked and the
internal Supabase password is rotated. No secret is printed.
`);
    return;
  }

  const password = await readPassword(options);
  const strengthError = validatePassword(password);
  if (strengthError) {
    fail(
      `The AKTO password is missing or too weak: ${strengthError}\n` +
        "Set OWNER_PASSWORD or use --password-stdin.",
    );
  }

  const supabaseUrl = requireSetting("SUPABASE_URL", "VITE_SUPABASE_URL");
  const serviceRoleKey = requireSetting("SUPABASE_SERVICE_ROLE_KEY");
  const encryptionKey = requireSetting("CREDENTIAL_ENCRYPTION_KEY");
  const ownerId = requireSetting("OWNER_USER_ID");

  if (!/^[0-9a-f-]{36}$/i.test(ownerId)) {
    fail("OWNER_USER_ID does not look like a Supabase user UUID.");
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
  });

  const { data, error } = await admin.auth.admin.getUserById(ownerId);
  if (error || !data.user) {
    fail(
      `Could not load OWNER_USER_ID=${ownerId}. Check the value and the service-role key.`,
    );
  }

  try {
    await setOwnerPassword(admin, { userId: ownerId, password, encryptionKey });
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
  }

  console.log(`
[password:set] Password updated.
  User ID: ${ownerId}
  Sessions revoked: yes
  Secret printed: no
`);
}

main().catch((error) => {
  fail(error instanceof Error ? error.message : String(error));
});
