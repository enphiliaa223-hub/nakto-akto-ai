import { describe, expect, it } from "vitest";
import {
  hashPassword,
  validatePassword,
  verifyPassword,
} from "../server/password";
import {
  hashPassword as hashPasswordScript,
  verifyPassword as verifyPasswordScript,
} from "../scripts/lib/password.mjs";

const PASSWORD = "correct horse battery staple";

describe("password hashing", () => {
  it("stores a versioned scrypt hash, never the password", async () => {
    const hash = await hashPassword(PASSWORD);
    expect(hash.startsWith("scrypt$32768$8$1$")).toBe(true);
    expect(hash).not.toContain(PASSWORD);
    expect(hash.split("$")).toHaveLength(6);
  });

  it("accepts the correct password and rejects wrong ones", async () => {
    const hash = await hashPassword(PASSWORD);
    await expect(verifyPassword(PASSWORD, hash)).resolves.toBe(true);
    await expect(verifyPassword(`${PASSWORD}!`, hash)).resolves.toBe(false);
    await expect(verifyPassword("", hash)).resolves.toBe(false);
  });

  it("uses a unique salt for every hash", async () => {
    const first = await hashPassword(PASSWORD);
    const second = await hashPassword(PASSWORD);
    expect(first).not.toBe(second);
    await expect(verifyPassword(PASSWORD, second)).resolves.toBe(true);
  });

  it("rejects malformed or hostile verifier values", async () => {
    await expect(verifyPassword(PASSWORD, "")).resolves.toBe(false);
    await expect(verifyPassword(PASSWORD, "plaintext")).resolves.toBe(false);
    await expect(
      verifyPassword(PASSWORD, "scrypt$999999999$8$1$c2FsdA$aGFzaA"),
    ).resolves.toBe(false);
  });

  it("enforces the documented minimum length", () => {
    expect(validatePassword("short")).toMatch(/at least 12/i);
    expect(validatePassword("            ")).toMatch(/whitespace/i);
    expect(validatePassword(PASSWORD)).toBeNull();
  });

  it("keeps the operator script and the server format compatible", async () => {
    const serverHash = await hashPassword(PASSWORD);
    await expect(verifyPasswordScript(PASSWORD, serverHash)).resolves.toBe(true);

    const scriptHash = await hashPasswordScript(PASSWORD);
    await expect(verifyPassword(PASSWORD, scriptHash)).resolves.toBe(true);
  });
});
