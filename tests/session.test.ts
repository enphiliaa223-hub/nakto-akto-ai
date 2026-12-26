import { beforeEach, describe, expect, it } from "vitest";
import {
  accessTokenExpiryMs,
  assertSameOrigin,
  clientAddress,
  hashClientAddress,
  parseCookies,
  readSessionToken,
  requestIsSecure,
  requireRequestHeader,
  serializeClearedSessionCookie,
  serializeSessionCookie,
} from "../server/auth";

type RequestLike = Parameters<typeof requestIsSecure>[0];

function request(
  headers: Record<string, string> = {},
  remoteAddress = "203.0.113.9",
): RequestLike {
  return {
    headers,
    socket: { remoteAddress },
  } as unknown as RequestLike;
}

function fakeJwt(payload: Record<string, unknown>): string {
  const encode = (value: unknown) =>
    Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${encode({ alg: "HS256" })}.${encode(payload)}.signature`;
}

describe("owner session cookie", () => {
  beforeEach(() => {
    process.env.SUPABASE_URL = "https://project.supabase.co";
    process.env.SUPABASE_ANON_KEY = "anon-key";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-key";
    process.env.OWNER_USER_ID = "d4f6b7c8-1234-4abc-9def-000000000001";
    process.env.CREDENTIAL_ENCRYPTION_KEY = Buffer.alloc(32, 1).toString("base64");
    process.env.APP_ORIGIN = "http://localhost:5173";
  });

  it("is HttpOnly, Strict, root-scoped, and Secure when requested", () => {
    const cookie = serializeSessionCookie("opaque-token", true);
    expect(cookie).toContain("__Host-akto_session=opaque-token");
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Strict");
    expect(cookie).toContain("Path=/");
    expect(cookie).toContain("Secure");
    expect(cookie).toContain("Max-Age=2592000");
  });

  it("omits Secure only for plain-HTTP local development", () => {
    const cookie = serializeSessionCookie("opaque-token", false);
    expect(cookie).not.toContain("Secure");
    expect(cookie).toContain("akto_session=opaque-token");
    expect(cookie).toContain("HttpOnly");
  });

  it("clears the cookie with Max-Age=0", () => {
    const cookie = serializeClearedSessionCookie(true);
    expect(cookie).toContain("__Host-akto_session=");
    expect(cookie).toContain("Max-Age=0");
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("Secure");
  });

  it("parses cookies without treating encoded characters as separators", () => {
    expect(
      parseCookies("other=1; akto_session=abc%2Bdef%3D; theme=dark"),
    ).toMatchObject({ other: "1", akto_session: "abc+def=", theme: "dark" });
    expect(parseCookies(undefined)).toEqual({});
  });

  it("prefers the __Host- session cookie but still accepts the legacy name", () => {
    expect(
      readSessionToken(
        request({
          cookie: "__Host-akto_session=new-token; akto_session=old-token",
        }),
      ),
    ).toBe("new-token");
    expect(
      readSessionToken(request({ cookie: "akto_session=old-token" })),
    ).toBe("old-token");
    expect(
      readSessionToken(
        request({
          cookie: "akto_session=old-token",
          "x-forwarded-proto": "https",
        }),
      ),
    ).toBeNull();
  });

  it("marks forwarded HTTPS requests as secure", () => {
    expect(requestIsSecure(request({ "x-forwarded-proto": "https" }))).toBe(true);
    expect(requestIsSecure(request())).toBe(false);
  });
});

describe("login throttling inputs", () => {
  it("hashes the client address instead of storing it", () => {
    const hash = hashClientAddress("203.0.113.9");
    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    expect(hash).not.toContain("203.0.113.9");
    expect(hashClientAddress("203.0.113.9")).toBe(hash);
    expect(hashClientAddress("203.0.113.10")).not.toBe(hash);
  });

  it("prefers the first forwarded address", () => {
    expect(
      clientAddress(
        request({ "x-forwarded-for": "198.51.100.4, 10.0.0.1" }, "10.0.0.2"),
      ),
    ).toBe("198.51.100.4");
    expect(clientAddress(request({}, "10.0.0.2"))).toBe("10.0.0.2");
  });
});

describe("access token expiry", () => {
  it("reads the JWT exp claim", () => {
    const token = fakeJwt({ exp: 1_900_000_000 });
    expect(accessTokenExpiryMs(token)).toBe(1_900_000_000_000);
  });

  it("returns null for malformed tokens", () => {
    expect(accessTokenExpiryMs("not-a-jwt")).toBeNull();
    expect(accessTokenExpiryMs(fakeJwt({}))).toBeNull();
  });
});

describe("cookie-authenticated request protection", () => {
  it("rejects a cross-site Origin", () => {
    expect(() =>
      assertSameOrigin(request({ origin: "https://evil.example" })),
    ).toThrowError(/origin/i);
  });

  it("accepts the configured app origin", () => {
    expect(() =>
      assertSameOrigin(request({ origin: "http://localhost:5173" })),
    ).not.toThrow();
  });

  it("requires the explicit AKTO request header", () => {
    expect(() => requireRequestHeader(request())).toThrowError(/verification/i);
    expect(() =>
      requireRequestHeader(request({ "x-akto-request": "1" })),
    ).not.toThrow();
  });
});
