import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const VERSION = "akto:v1";
const ALGORITHM = "aes-256-gcm";
const IV_BYTES = 12;
const TAG_BYTES = 16;

export const INTERNAL_PASSWORD_AAD = "akto-ai:owner-internal-password:v1";
export const SESSION_TOKEN_AAD = "akto-ai:session-token:v1";

export function parseEncryptionKey(raw) {
  const value = String(raw ?? "").trim();
  const key = /^[0-9a-fA-F]{64}$/.test(value)
    ? Buffer.from(value, "hex")
    : Buffer.from(value, "base64");

  if (key.length !== 32) {
    throw new Error(
      "CREDENTIAL_ENCRYPTION_KEY must decode to exactly 32 bytes (AES-256).",
    );
  }
  return key;
}

export function encryptValue(plaintext, rawKey, aad) {
  if (!plaintext) throw new Error("Cannot encrypt an empty value.");
  const key = parseEncryptionKey(rawKey);
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  cipher.setAAD(Buffer.from(aad));
  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `${VERSION}:${Buffer.concat([iv, tag, encrypted]).toString("base64")}`;
}

export function decryptValue(payload, rawKey, aad) {
  if (typeof payload !== "string" || !payload.startsWith(`${VERSION}:`)) {
    throw new Error("Unsupported encrypted value format.");
  }
  const combined = Buffer.from(payload.slice(VERSION.length + 1), "base64");
  if (combined.length <= IV_BYTES + TAG_BYTES) {
    throw new Error("Stored encrypted value is malformed.");
  }

  const key = parseEncryptionKey(rawKey);
  const iv = combined.subarray(0, IV_BYTES);
  const tag = combined.subarray(IV_BYTES, IV_BYTES + TAG_BYTES);
  const ciphertext = combined.subarray(IV_BYTES + TAG_BYTES);
  const decipher = createDecipheriv(ALGORITHM, key, iv);
  decipher.setAAD(Buffer.from(aad));
  decipher.setAuthTag(tag);
  return Buffer.concat([
    decipher.update(ciphertext),
    decipher.final(),
  ]).toString("utf8");
}
