import { describe, expect, it } from "vitest";
import {
  decryptCredential,
  encryptCredential,
  isMaskedOrEmpty,
  keyFingerprint,
  maskCredential,
  parseEncryptionKey,
} from "../server/crypto";
import { TEST_ENCRYPTION_KEY } from "./fixtures";

describe("credential encryption", () => {
  it("round-trips a credential through AES-256-GCM", () => {
    const plaintext = "sk-live-this-is-a-secret-1234";
    const encrypted = encryptCredential(plaintext, TEST_ENCRYPTION_KEY);

    expect(encrypted.ciphertext.startsWith("akto:v1:")).toBe(true);
    expect(encrypted.ciphertext).not.toContain(plaintext);
    expect(decryptCredential(encrypted.ciphertext, TEST_ENCRYPTION_KEY)).toBe(
      plaintext,
    );
  });

  it("uses a fresh IV for every encryption", () => {
    const first = encryptCredential("same-secret", TEST_ENCRYPTION_KEY);
    const second = encryptCredential("same-secret", TEST_ENCRYPTION_KEY);
    expect(first.ciphertext).not.toBe(second.ciphertext);
  });

  it("fails with a different key", () => {
    const encrypted = encryptCredential("secret-value", TEST_ENCRYPTION_KEY);
    const otherKey = Buffer.alloc(32, 0x11).toString("base64");
    expect(() => decryptCredential(encrypted.ciphertext, otherKey)).toThrow(
      /could not be decrypted/i,
    );
  });

  it("rejects tampered ciphertext", () => {
    const encrypted = encryptCredential("secret-value", TEST_ENCRYPTION_KEY);
    const separator = encrypted.ciphertext.indexOf(":");
    const prefix = encrypted.ciphertext.slice(0, separator);
    const bytes = Buffer.from(encrypted.ciphertext.slice(separator + 1), "base64");
    bytes[bytes.length - 5] ^= 0xff;
    const tampered = `${prefix}:${bytes.toString("base64")}`;
    expect(() => decryptCredential(tampered, TEST_ENCRYPTION_KEY)).toThrow();
  });

  it("rejects malformed payloads", () => {
    expect(() => decryptCredential("not-akto:v1:abc", TEST_ENCRYPTION_KEY)).toThrow(
      /unsupported/i,
    );
    expect(() => decryptCredential("akto:v1:AAAA", TEST_ENCRYPTION_KEY)).toThrow(
      /malformed/i,
    );
    expect(() => encryptCredential("   ", TEST_ENCRYPTION_KEY)).toThrow(/empty/i);
  });

  it("accepts both base64 and hex 32-byte keys", () => {
    const hex = Buffer.alloc(32, 0x07).toString("hex");
    expect(parseEncryptionKey(TEST_ENCRYPTION_KEY).length).toBe(32);
    expect(parseEncryptionKey(hex).length).toBe(32);
    expect(keyFingerprint(TEST_ENCRYPTION_KEY)).toBe(keyFingerprint(TEST_ENCRYPTION_KEY));
    expect(keyFingerprint(TEST_ENCRYPTION_KEY)).not.toBe(keyFingerprint(hex));
  });

  it("rejects keys that are not exactly 32 bytes", () => {
    expect(() => parseEncryptionKey(Buffer.alloc(16).toString("base64"))).toThrow(
      /32 bytes/i,
    );
    expect(() => parseEncryptionKey("")).toThrow();
  });

  it("masks credentials and detects masked input", () => {
    expect(maskCredential("sk-test-abcd")).toBe("••••••••••abcd");
    expect(maskCredential("ab")).toBe("••••••••••ab");
    expect(isMaskedOrEmpty("")).toBe(true);
    expect(isMaskedOrEmpty("••••••••••1234")).toBe(true);
    expect(isMaskedOrEmpty("sk-test-abcd")).toBe(false);
  });
});
