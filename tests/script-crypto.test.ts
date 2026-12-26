import { describe, expect, it } from "vitest";
import {
  decryptValue,
  encryptValue,
  SESSION_TOKEN_AAD,
} from "../server/crypto";
import {
  decryptValue as decryptValueScript,
  encryptValue as encryptValueScript,
} from "../scripts/lib/secure.mjs";

const KEY = Buffer.alloc(32, 7).toString("base64");

describe("operator script encryption compatibility", () => {
  it("decrypts server ciphertext with the script helper", () => {
    const value = "supabase-refresh-token-value";
    const payload = encryptValue(value, KEY, SESSION_TOKEN_AAD);
    expect(decryptValueScript(payload, KEY, SESSION_TOKEN_AAD)).toBe(value);
  });

  it("decrypts script ciphertext with the server helper", () => {
    const value = "internal-supabase-password";
    const payload = encryptValueScript(value, KEY, SESSION_TOKEN_AAD);
    expect(decryptValue(payload, KEY, SESSION_TOKEN_AAD)).toBe(value);
  });

  it("rejects a different AAD", () => {
    const payload = encryptValue("value", KEY, SESSION_TOKEN_AAD);
    expect(() =>
      decryptValue(payload, KEY, "akto-ai:different-domain:v1"),
    ).toThrow();
  });
});
