import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";

const VERSION = "akto:v1";
const PROVIDER_AAD = "akto-ai:provider-credential:v1";
export const INTERNAL_PASSWORD_AAD = "akto-ai:owner-internal-password:v1";
export const SESSION_TOKEN_AAD = "akto-ai:session-token:v1";
const ALGORITHM = "aes-256-gcm";
const IV_BYTES = 12;
const TAG_BYTES = 16;

export interface EncryptedCredential {
  ciphertext: string;
  hint: string;
  keyFingerprint: string;
}

export function parseEncryptionKey(raw: string): Buffer {
  const value = raw.trim();
  let key: Buffer;

  if (/^[0-9a-fA-F]{64}$/.test(value)) {
    key = Buffer.from(value, "hex");
  } else {
    try {
      key = Buffer.from(value, "base64");
    } catch {
      throw new Error("CREDENTIAL_ENCRYPTION_KEY is not valid base64 or hex");
    }
  }

  if (key.length !== 32) {
    throw new Error(
      "CREDENTIAL_ENCRYPTION_KEY must decode to exactly 32 bytes (AES-256).",
    );
  }

  return key;
}

export function keyFingerprint(raw: string): string {
  return createHash("sha256").update(parseEncryptionKey(raw)).digest("hex").slice(0, 12);
}

export function encryptCredential(
  plaintext: string,
  rawKey: string,
): EncryptedCredential {
  const trimmed = plaintext.trim();
  if (!trimmed) throw new Error("Cannot encrypt an empty credential.");

  return {
    ciphertext: encryptValue(trimmed, rawKey, PROVIDER_AAD),
    hint: maskCredential(trimmed),
    keyFingerprint: keyFingerprint(rawKey),
  };
}

export function decryptCredential(
  payload: string,
  rawKey: string,
): string {
  if (!payload.startsWith(`${VERSION}:`)) {
    throw new Error("Unsupported credential format.");
  }
  const combined = Buffer.from(payload.slice(VERSION.length + 1), "base64");
  if (combined.length <= IV_BYTES + TAG_BYTES) {
    throw new Error("Stored credential is malformed.");
  }

  try {
    return decryptValue(payload, rawKey, PROVIDER_AAD);
  } catch {
    throw new Error(
      "The saved credential could not be decrypted with the current encryption key.",
    );
  }
}

/**
 * AES-256-GCM encryption for server-held values (session tokens, internal
 * credentials). A caller-supplied AAD keeps ciphertexts domain-separated.
 */
export function encryptValue(
  plaintext: string,
  rawKey: string,
  aad: string,
): string {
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

export function decryptValue(
  payload: string,
  rawKey: string,
  aad: string,
): string {
  if (!payload.startsWith(`${VERSION}:`)) {
    throw new Error("Unsupported encrypted value format.");
  }

  const encoded = payload.slice(VERSION.length + 1);
  const combined = Buffer.from(encoded, "base64");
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

export function maskCredential(secret: string): string {
  const cleaned = secret.trim();
  const suffix = cleaned.length >= 4 ? cleaned.slice(-4) : cleaned.slice(-2);
  return `••••••••••${suffix}`;
}

export function isMaskedOrEmpty(value: string | undefined | null): boolean {
  if (!value) return true;
  const trimmed = value.trim();
  return trimmed.length === 0 || /^[•*]+/.test(trimmed);
}
