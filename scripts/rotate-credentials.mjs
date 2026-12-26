#!/usr/bin/env node
/**
 * Re-encrypt every stored provider credential and the owner's internal
 * Supabase password for a new CREDENTIAL_ENCRYPTION_KEY.
 *
 * The script is a dry run unless --apply is passed. It never prints plaintext
 * credentials and only stores the new ciphertext after a successful decrypt.
 * Applying the rotation also revokes active AKTO sessions, so the owner must
 * sign in again after the new key is deployed.
 *
 * Usage:
 *   OLD_CREDENTIAL_ENCRYPTION_KEY='...' \
 *   NEW_CREDENTIAL_ENCRYPTION_KEY='...' \
 *   npm run keys:rotate
 *
 *   ... npm run keys:rotate -- --apply
 *
 * Required environment:
 *   SUPABASE_URL (or VITE_SUPABASE_URL)
 *   SUPABASE_SERVICE_ROLE_KEY
 *   OLD_CREDENTIAL_ENCRYPTION_KEY
 *   NEW_CREDENTIAL_ENCRYPTION_KEY
 *
 * Rotate during a short maintenance window: after writing new ciphertext the
 * running deployment can no longer read credentials until its
 * CREDENTIAL_ENCRYPTION_KEY is updated and redeployed.
 */
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { loadEnv } from "./lib/env.mjs";

const VERSION = "akto:v1";
const PROVIDER_AAD = "akto-ai:provider-credential:v1";
const INTERNAL_PASSWORD_AAD = "akto-ai:owner-internal-password:v1";
const ALGORITHM = "aes-256-gcm";
const IV_BYTES = 12;
const TAG_BYTES = 16;
const PAGE_SIZE = 500;

loadEnv();

function fail(message) {
  console.error(`\n[keys:rotate] ${message}\n`);
  process.exit(1);
}

function usage() {
  console.log(`
Usage: npm run keys:rotate [-- --apply] [--force]

  (no flags)   Dry run: verify decryption and report what would change.
  --apply      Write re-encrypted credentials to the database.
  --force      Continue when a row's stored key fingerprint does not match
               OLD_CREDENTIAL_ENCRYPTION_KEY but decryption still succeeds.

Required: SUPABASE_URL (or VITE_SUPABASE_URL), SUPABASE_SERVICE_ROLE_KEY,
OLD_CREDENTIAL_ENCRYPTION_KEY, NEW_CREDENTIAL_ENCRYPTION_KEY.
`);
}

function resolveSetting(primary, fallback) {
  const value = (process.env[primary] ?? (fallback ? process.env[fallback] : ""))?.trim();
  return value || "";
}

function parseKey(raw, label) {
  if (!raw) fail(`${label} is required.`);

  const value = raw.trim();
  let key;
  if (/^[0-9a-fA-F]{64}$/.test(value)) {
    key = Buffer.from(value, "hex");
  } else {
    key = Buffer.from(value, "base64");
  }

  if (key.length !== 32) {
    fail(`${label} must decode to exactly 32 bytes (base64 or 64 hex characters).`);
  }
  return key;
}

function fingerprint(key) {
  return createHash("sha256").update(key).digest("hex").slice(0, 12);
}

function decryptCredential(payload, key, aad = PROVIDER_AAD) {
  if (typeof payload !== "string" || !payload.startsWith(`${VERSION}:`)) {
    throw new Error("Unsupported credential format.");
  }

  const combined = Buffer.from(payload.slice(VERSION.length + 1), "base64");
  if (combined.length <= IV_BYTES + TAG_BYTES) {
    throw new Error("Stored credential is malformed.");
  }

  const iv = combined.subarray(0, IV_BYTES);
  const tag = combined.subarray(IV_BYTES, IV_BYTES + TAG_BYTES);
  const ciphertext = combined.subarray(IV_BYTES + TAG_BYTES);

  const decipher = createDecipheriv(ALGORITHM, key, iv);
  decipher.setAAD(Buffer.from(aad));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}

function encryptCredential(plaintext, key, aad = PROVIDER_AAD) {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  cipher.setAAD(Buffer.from(aad));
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${VERSION}:${Buffer.concat([iv, tag, encrypted]).toString("base64")}`;
}

function keysEqual(a, b) {
  return a.length === b.length && timingSafeEqual(a, b);
}

async function loadProviders(admin) {
  const rows = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await admin
      .from("provider_configs")
      .select("id,name,encrypted_api_key,encryption_key_fingerprint")
      .order("created_at", { ascending: true })
      .range(from, from + PAGE_SIZE - 1);

    if (error) {
      throw new Error(
        `Could not read provider_configs: ${error.message}. ` +
          "Run the SQL migration first and check the service-role key.",
      );
    }

    const page = data ?? [];
    rows.push(...page);
    if (page.length < PAGE_SIZE) break;
  }
  return rows;
}

async function loadOwnerCredentials(admin) {
  const { data, error } = await admin
    .from("owner_credentials")
    .select("user_id,internal_password_encrypted");

  if (error) {
    if (error.code === "42P01") return [];
    throw new Error(`Could not read owner_credentials: ${error.message}`);
  }
  return data ?? [];
}

async function rotateOwnerCredentials(admin, oldKey, newKey, apply) {
  const results = [];
  const rows = await loadOwnerCredentials(admin);

  for (const row of rows) {
    const label = `owner internal password (${row.user_id})`;
    let plaintext;
    try {
      plaintext = decryptCredential(
        row.internal_password_encrypted,
        oldKey,
        INTERNAL_PASSWORD_AAD,
      );
    } catch (error) {
      results.push({
        label,
        status: "decrypt-failed",
        message: error instanceof Error ? error.message : "unknown decryption error",
      });
      continue;
    }

    const ciphertext = encryptCredential(
      plaintext,
      newKey,
      INTERNAL_PASSWORD_AAD,
    );

    if (!apply) {
      results.push({ label, status: "ready" });
      continue;
    }

    const { data, error } = await admin
      .from("owner_credentials")
      .update({ internal_password_encrypted: ciphertext })
      .eq("user_id", row.user_id)
      .eq("internal_password_encrypted", row.internal_password_encrypted)
      .select("user_id");

    if (error) {
      results.push({ label, status: "update-failed", message: error.message });
    } else if (!data || data.length === 0) {
      results.push({
        label,
        status: "update-failed",
        message: "the row changed during rotation; re-run the script",
      });
    } else {
      results.push({ label, status: "rotated" });
    }
  }

  return results;
}

async function main() {
  const args = new Set(process.argv.slice(2));
  if (args.has("--help") || args.has("-h")) {
    usage();
    return;
  }
  if ([...args].some((arg) => !["--apply", "--force", "--help", "-h"].includes(arg))) {
    usage();
    fail(`Unknown argument: ${[...args].find((arg) => !["--apply", "--force", "--help", "-h"].includes(arg))}`);
  }

  const apply = args.has("--apply");
  const force = args.has("--force");

  const supabaseUrl = resolveSetting("SUPABASE_URL", "VITE_SUPABASE_URL");
  const serviceRoleKey = resolveSetting("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl) fail("SUPABASE_URL (or VITE_SUPABASE_URL) is required.");
  if (!serviceRoleKey) fail("SUPABASE_SERVICE_ROLE_KEY is required.");

  const oldKey = parseKey(
    process.env.OLD_CREDENTIAL_ENCRYPTION_KEY,
    "OLD_CREDENTIAL_ENCRYPTION_KEY",
  );
  const newKey = parseKey(
    process.env.NEW_CREDENTIAL_ENCRYPTION_KEY,
    "NEW_CREDENTIAL_ENCRYPTION_KEY",
  );

  if (keysEqual(oldKey, newKey)) {
    fail("The old and new encryption keys are identical; nothing to rotate.");
  }

  const oldFingerprint = fingerprint(oldKey);
  const newFingerprint = fingerprint(newKey);

  console.log(`[keys:rotate] Mode: ${apply ? "APPLY" : "dry run"}`);
  console.log(`[keys:rotate] Old key fingerprint: ${oldFingerprint}`);
  console.log(`[keys:rotate] New key fingerprint: ${newFingerprint}`);

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
  });

  const providers = await loadProviders(admin);
  if (providers.length === 0) {
    console.log("[keys:rotate] No provider configurations found.");
  }

  const results = [];
  for (const provider of providers) {
    const label = `${provider.name} (${provider.id})`;

    if (
      provider.encryption_key_fingerprint &&
      provider.encryption_key_fingerprint !== oldFingerprint
    ) {
      const message =
        `stored fingerprint ${provider.encryption_key_fingerprint} does not match ` +
        `OLD_CREDENTIAL_ENCRYPTION_KEY (${oldFingerprint})`;
      if (!force) {
        results.push({ label, status: "fingerprint-mismatch", message });
        continue;
      }
      console.warn(`[keys:rotate] Warning: ${label}: ${message}; continuing due to --force.`);
    }

    let plaintext;
    try {
      plaintext = decryptCredential(provider.encrypted_api_key, oldKey);
    } catch (error) {
      results.push({
        label,
        status: "decrypt-failed",
        message: error instanceof Error ? error.message : "unknown decryption error",
      });
      continue;
    }

    const ciphertext = encryptCredential(plaintext, newKey);

    if (!apply) {
      results.push({ label, status: "ready" });
      continue;
    }

    const { data, error } = await admin
      .from("provider_configs")
      .update({
        encrypted_api_key: ciphertext,
        encryption_key_fingerprint: newFingerprint,
      })
      .eq("id", provider.id)
      .eq("encrypted_api_key", provider.encrypted_api_key)
      .select("id");

    if (error) {
      results.push({ label, status: "update-failed", message: error.message });
    } else if (!data || data.length === 0) {
      results.push({
        label,
        status: "update-failed",
        message: "the row changed during rotation; re-run the script",
      });
    } else {
      results.push({ label, status: "rotated" });
    }
  }

  const ownerResults = await rotateOwnerCredentials(admin, oldKey, newKey, apply);
  results.push(...ownerResults);

  if (apply) {
    const { error: sessionError } = await admin
      .from("owner_sessions")
      .delete()
      .neq("id", "");
    if (sessionError && sessionError.code !== "42P01") {
      console.warn(
        `[keys:rotate] Could not clear owner sessions: ${sessionError.message}. ` +
          "Sessions will expire naturally.",
      );
    }
  }

  console.log("\n[keys:rotate] Results:");
  for (const result of results) {
    const suffix = result.message ? ` — ${result.message}` : "";
    console.log(`  ${result.status.padEnd(20)} ${result.label}${suffix}`);
  }

  const counts = results.reduce((accumulator, result) => {
    accumulator[result.status] = (accumulator[result.status] ?? 0) + 1;
    return accumulator;
  }, {});

  const blocked =
    (counts["fingerprint-mismatch"] ?? 0) +
    (counts["decrypt-failed"] ?? 0) +
    (counts["update-failed"] ?? 0);

  console.log("\n[keys:rotate] Summary:");
  for (const [status, count] of Object.entries(counts)) {
    console.log(`  ${status}: ${count}`);
  }

  if (!apply) {
    console.log(
      "\n[keys:rotate] Dry run complete. No changes were written. " +
        "Re-run with --apply during a maintenance window.",
    );
  } else {
    console.log(
      "\n[keys:rotate] Credentials re-encrypted. NOW update CREDENTIAL_ENCRYPTION_KEY " +
        "to the new key in Vercel and redeploy before resuming chat traffic.",
    );
  }

  if (blocked > 0) {
    console.error(
      `\n[keys:rotate] ${blocked} provider(s) need attention. ` +
        "Do not switch the production key until they are resolved.",
    );
    process.exitCode = 1;
  }
}

main().catch((error) => {
  fail(error instanceof Error ? error.message : String(error));
});
