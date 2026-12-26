import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

function source(path: string): string {
  return readFileSync(resolve(process.cwd(), path), "utf8");
}

describe("password-only login surface", () => {
  const login = source("src/components/auth/LoginPage.tsx");

  it("has no email field or registration flow", () => {
    expect(login).not.toMatch(/type=["']email["']/);
    expect(login).not.toMatch(/name=["']email["']/);
    expect(login).not.toMatch(/forgot password/i);
    expect(login).not.toMatch(/create account|sign up|register/i);
  });

  it("offers a single password field with show/hide and loading state", () => {
    expect(login).toMatch(/id="password"/);
    expect(login).toMatch(/autoComplete="current-password"/);
    expect(login).toMatch(/showPassword \? "text" : "password"/);
    expect(login).toMatch(/Signing in/);
  });

  it("never persists the password or session in browser storage", () => {
    const authContext = source("src/context/AuthContext.tsx");
    const session = source("src/lib/session.ts");
    for (const text of [login, authContext, session]) {
      expect(text).not.toMatch(/localStorage|sessionStorage/);
    }
  });

  it("does not keep the old email reset route", () => {
    expect(source("src/App.tsx")).not.toMatch(/reset-password|ResetPasswordPage/);
  });
});
