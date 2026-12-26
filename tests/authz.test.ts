import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../server/errors";
import { authenticate, requireOwner } from "../server/supabase";

const getUser = vi.hoisted(() => vi.fn());

vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({ auth: { getUser } }),
}));

const OWNER_ID = "d4f6b7c8-1234-4abc-9def-000000000001";

function request(authorization?: string): Parameters<typeof authenticate>[0] {
  return {
    headers: authorization ? { authorization } : {},
  } as Parameters<typeof authenticate>[0];
}

describe("server-side owner authorization", () => {
  beforeEach(() => {
    process.env.SUPABASE_URL = "https://project.supabase.co";
    process.env.SUPABASE_ANON_KEY = "anon-key";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-key";
    process.env.OWNER_USER_ID = OWNER_ID;
    process.env.CREDENTIAL_ENCRYPTION_KEY = Buffer.alloc(32, 1).toString("base64");
    getUser.mockReset();
    getUser.mockResolvedValue({
      data: { user: { id: OWNER_ID, email: "owner@example.com" } },
      error: null,
    });
  });

  it("rejects requests without a bearer token", async () => {
    await expect(authenticate(request())).rejects.toMatchObject({
      status: 401,
      code: "unauthorized",
    });
  });

  it("rejects malformed authorization headers", async () => {
    await expect(authenticate(request("Token abc"))).rejects.toMatchObject({
      status: 401,
      code: "unauthorized",
    });
  });

  it("rejects invalid Supabase sessions", async () => {
    getUser.mockResolvedValue({
      data: { user: null },
      error: { message: "invalid JWT" },
    });
    await expect(authenticate(request("Bearer invalid-token"))).rejects.toMatchObject({
      status: 401,
      code: "invalid_session",
    });
  });

  it("marks the configured owner as authorized", async () => {
    const result = await authenticate(request("Bearer valid-token"));
    expect(result.isOwner).toBe(true);
    expect(result.user.id).toBe(OWNER_ID);
    await expect(requireOwner(request("Bearer valid-token"))).resolves.toMatchObject({
      isOwner: true,
    });
  });

  it("denies a valid session that is not the configured owner", async () => {
    getUser.mockResolvedValue({
      data: { user: { id: "some-other-user", email: "other@example.com" } },
      error: null,
    });

    const result = await authenticate(request("Bearer valid-token"));
    expect(result.isOwner).toBe(false);

    await expect(requireOwner(request("Bearer valid-token"))).rejects.toMatchObject({
      status: 403,
      code: "forbidden",
    });
    await expect(requireOwner(request("Bearer valid-token"))).rejects.toBeInstanceOf(
      ApiError,
    );
  });
});
