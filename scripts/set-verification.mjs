#!/usr/bin/env node
/**
 * Set (or clear) the extra verification answer required before password
 * changes.
 *
 * The answer is read from AKTO_VERIFICATION_ANSWER or standard input. Only a
 * scrypt verifier is written to `owner_credentials.verification_hash`; the
 * plaintext is never printed, logged, passed as an argument, or stored in the
 * repository.
 *
 * Usage:
 *   AKTO_VERIFICATION_ANSWER='31/12/2000' npm run verification:set
 *   printf '31/12/2000' | npm run verification:set -- --answer-stdin
 *   npm run verification:set -- --clear
 */
import { createClient } from "@supabase/supabase-js";
import { loadEnv } from "./lib/env.mjs";
import { hashPassword } from "./lib/password.mjs";

loadEnv();

function fail(message) {
  console.error(`\n[verification:set] ${message}\n`);
  process.exit(1);
}

export function normalizeAnswer(input) {
  if (typeof input !== "string") return null;
  const trimmed = input.trim();
  if (!trimmed) return null;

  let year;
  let month;
  let day;

  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(trimmed);
  if (iso) {
    [, year, month, day] = iso;
  } else {
    const dayFirst = /^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})$/.exec(trimmed);
    if (!dayFirst) return null;
    [, day, month, year] = dayFirst;
  }

  const dayNumber = Number(day);
  const monthNumber = Number(month);
  const yearNumber = Number(year);
  if (
    !Number.isInteger(dayNumber) ||
    !Number.isInteger(monthNumber) ||
    !Number.isInteger(yearNumber) ||
    yearNumber < 1900 ||
    yearNumber > 2200 ||
    monthNumber < 1 ||
    monthNumber > 12 ||
    dayNumber < 1 ||
    dayNumber > 31
  ) {
    return null;
  }

  const candidate = new Date(Date.UTC(yearNumber, monthNumber - 1, dayNumber));
  if (
    candidate.getUTCFullYear() !== yearNumber ||
    candidate.getUTCMonth() !== monthNumber - 1 ||
    candidate.getUTCDate() !== dayNumber
  ) {
    return null;
  }

  const pad = (value) => String(value).padStart(2, "0");
  return `${year}-${pad(month)}-${pad(day)}`;
}

function parseArgs(argv) {
  const options = { answerStdin: false, clear: false, help: false };
  for (const arg of argv) {
    if (arg === "--answer-stdin") options.answerStdin = true;
    else if (arg === "--clear") options.clear = true;
    else if (arg === "--help" || arg === "-h") options.help = true;
    else fail(`Unknown argument: ${arg}`);
  }
  return options;
}

async function readAnswer(options) {
  if (options.answerStdin) {
    const chunks = [];
    for await (const chunk of process.stdin) chunks.push(chunk);
    return Buffer.concat(chunks).toString("utf8").replace(/\r?\n$/, "");
  }
  return process.env.AKTO_VERIFICATION_ANSWER ?? "";
}

function requireSetting(name) {
  const value = process.env[name]?.trim();
  if (!value) fail(`Missing ${name}. Add it to .env.local or export it in the shell.`);
  return value;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log(`
Usage: npm run verification:set [--answer-stdin | --clear]

Sets the extra answer required before the owner password can be changed.
Accepted formats: YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY.
Only a scrypt verifier is stored. Run the SQL migrations first.
`);
    return;
  }

  const ownerId = requireSetting("OWNER_USER_ID");
  const supabaseUrl = requireSetting("SUPABASE_URL");
  const serviceRoleKey = requireSetting("SUPABASE_SERVICE_ROLE_KEY");

  let verificationHash = null;
  if (!options.clear) {
    const answer = await readAnswer(options);
    const normalized = normalizeAnswer(answer);
    if (!normalized) {
      fail("The answer is missing or not a valid date (YYYY-MM-DD or DD/MM/YYYY).");
    }
    verificationHash = await hashPassword(normalized);
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
  });

  const { data, error } = await admin
    .from("owner_credentials")
    .update({ verification_hash: verificationHash })
    .eq("user_id", ownerId)
    .select("user_id")
    .maybeSingle();

  if (error) {
    if (error.code === "42703" || /verification_hash/.test(error.message ?? "")) {
      fail(
        "The verification_hash column is missing. Run " +
          "supabase/migrations/20261024000000_appearance_and_verification.sql " +
          "in the Supabase SQL editor first.",
      );
    }
    fail(`Could not update the verifier: ${error.message}`);
  }
  if (!data) {
    fail("No owner_credentials row exists. Run npm run owner:create first.");
  }

  console.log(`
[verification:set] Extra verification ${verificationHash ? "enabled" : "disabled"}.
  User ID: ${ownerId}
  Secret printed: no
  Password changes now require this answer: ${verificationHash ? "yes" : "no"}
`);
}

main().catch((error) => {
  fail(error instanceof Error ? error.message : String(error));
});
