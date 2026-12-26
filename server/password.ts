import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const scrypt = promisify(scryptCallback) as (
  password: string | Buffer,
  salt: Buffer,
  keylen: number,
  options: { N: number; r: number; p: number; maxmem: number },
) => Promise<Buffer>;

/**
 * scrypt parameters. N=2^15 keeps a single verification around 50-100 ms on
 * typical serverless hardware while staying within Node's default memory
 * budget when maxmem is raised explicitly.
 */
export const SCRYPT_N = 32_768;
export const SCRYPT_R = 8;
export const SCRYPT_P = 1;
const KEY_BYTES = 64;
const SALT_BYTES = 16;
const MAX_MEM = 128 * 1024 * 1024;
const PREFIX = "scrypt";

export const MIN_PASSWORD_LENGTH = 12;
export const MAX_PASSWORD_LENGTH = 1024;

export function validatePassword(password: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    return "That password is too long.";
  }
  if (!/\S/.test(password)) {
    return "The password cannot be only whitespace.";
  }
  return null;
}

function encode(buffer: Buffer): string {
  return buffer.toString("base64url");
}

function decode(value: string): Buffer {
  return Buffer.from(value, "base64url");
}

interface ParsedHash {
  n: number;
  r: number;
  p: number;
  salt: Buffer;
  hash: Buffer;
}

export function parsePasswordHash(stored: string): ParsedHash | null {
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== PREFIX) return null;

  const n = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  if (
    !Number.isInteger(n) ||
    !Number.isInteger(r) ||
    !Number.isInteger(p) ||
    n < 1_024 ||
    n > 1_048_576 ||
    r < 1 ||
    r > 32 ||
    p < 1 ||
    p > 16
  ) {
    return null;
  }

  try {
    const salt = decode(parts[4]);
    const hash = decode(parts[5]);
    if (salt.length < 8 || hash.length < 16 || hash.length > 128) return null;
    return { n, r, p, salt, hash };
  } catch {
    return null;
  }
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_BYTES);
  const derived = (await scrypt(password, salt, KEY_BYTES, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: MAX_MEM,
  })) as Buffer;

  return [
    PREFIX,
    SCRYPT_N,
    SCRYPT_R,
    SCRYPT_P,
    encode(salt),
    encode(derived),
  ].join("$");
}

export async function verifyPassword(
  password: string,
  stored: string,
): Promise<boolean> {
  const parsed = parsePasswordHash(stored);
  if (!parsed) return false;

  try {
    const derived = (await scrypt(password, parsed.salt, parsed.hash.length, {
      N: parsed.n,
      r: parsed.r,
      p: parsed.p,
      maxmem: MAX_MEM,
    })) as Buffer;

    return (
      derived.length === parsed.hash.length &&
      timingSafeEqual(derived, parsed.hash)
    );
  } catch {
    return false;
  }
}

/**
 * A fixed hash used to keep response timing similar when no credentials have
 * been provisioned yet. The value is a hash of a random throwaway string; it is
 * not a credential and cannot be used to sign in.
 */
export const DUMMY_PASSWORD_HASH =
  "scrypt$32768$8$1$YWtvdGhpcm93YXdheXNhbHQ$" +
  "Z9mQ3n4xJm8Y1s0T2v6bR5cK7pL9wF3hN4qS8uD1eG6jA0iC2oM5tV7yB3rE9kX1zH4pQ8wN6sF2dL5gJ7aC0b";

export async function burnPasswordCheck(password: string): Promise<void> {
  await verifyPassword(password, DUMMY_PASSWORD_HASH);
}
