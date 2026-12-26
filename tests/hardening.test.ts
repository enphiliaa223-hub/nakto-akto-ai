import type { VercelRequest } from "@vercel/node";
import { describe, expect, it } from "vitest";
import { sanitizeAttachments } from "../server/chat";
import { ApiError } from "../server/errors";
import { getRouteSegments, readJsonBody } from "../server/http";
import {
  isPublicAddress,
  normalizeBaseUrl,
  normalizeHostname,
} from "../server/providers/url";
import { redactSecrets } from "../server/redact";
import type { MessageAttachment } from "../shared/types";
import { chatSchema } from "../api/[...route]";

describe("SSRF address classification", () => {
  it("accepts globally routable unicast addresses", () => {
    expect(isPublicAddress("8.8.8.8")).toBe(true);
    expect(isPublicAddress("1.1.1.1")).toBe(true);
    expect(isPublicAddress("2001:4860:4860::8888")).toBe(true);
    expect(isPublicAddress("2606:4700:4700::1111")).toBe(true);
  });

  it("rejects loopback, private, link-local, CGNAT, and reserved ranges", () => {
    for (const address of [
      "127.0.0.1",
      "10.0.0.1",
      "172.16.0.1",
      "192.168.1.1",
      "169.254.169.254",
      "100.64.0.1",
      "192.0.2.1",
      "198.18.0.1",
      "0.0.0.0",
      "255.255.255.255",
      "::1",
      "fd00::1",
      "fe80::1",
      "::",
      "2001:db8::1",
      "ff02::1",
      "::ffff:127.0.0.1",
      "::ffff:10.0.0.1",
    ]) {
      expect(isPublicAddress(address), address).toBe(false);
    }
  });

  it("rejects values that are not IP addresses", () => {
    expect(isPublicAddress("example.com")).toBe(false);
    expect(isPublicAddress("")).toBe(false);
  });
});

describe("hostname normalization", () => {
  it("strips brackets, zone IDs, and trailing root dots", () => {
    expect(normalizeHostname("LocalHost.")).toBe("localhost");
    expect(normalizeHostname("[::1]")).toBe("::1");
    expect(normalizeHostname("[fe80::1%eth0]")).toBe("fe80::1");
    expect(normalizeHostname("example.com...")).toBe("example.com");
  });
});

describe("provider base URL hardening", () => {
  it("rejects alias hostnames that resolve to localhost", () => {
    expect(() =>
      normalizeBaseUrl("openai-compatible", "https://localhost./v1"),
    ).toThrow(/Private/i);
  });

  it("rejects bracketed and IPv4-mapped loopback addresses", () => {
    expect(() =>
      normalizeBaseUrl("openai-compatible", "https://[::1]/v1"),
    ).toThrow(/Private/i);
    expect(() =>
      normalizeBaseUrl("openai-compatible", "https://[::ffff:127.0.0.1]/v1"),
    ).toThrow(/Private/i);
  });

  it("rejects cloud metadata and internal suffix hostnames", () => {
    expect(() =>
      normalizeBaseUrl("openai-compatible", "https://169.254.169.254/latest"),
    ).toThrow(/Private/i);
    expect(() =>
      normalizeBaseUrl("openai-compatible", "https://metadata.internal/v1"),
    ).toThrow(/Private/i);
  });
});

describe("attachment sanitization", () => {
  const file: MessageAttachment = {
    id: "file-1",
    kind: "file",
    name: "notes.md",
    mimeType: "text/markdown",
    size: 42,
    text: "Isi file yang harus sampai ke model.",
  };

  it("keeps extracted file text", () => {
    const [clean] = sanitizeAttachments([file]);
    expect(clean.kind).toBe("file");
    expect(clean.text).toBe(file.text);
  });

  it("keeps file text through the chat API schema", () => {
    const parsed = chatSchema.parse({
      conversationId: "11111111-1111-4111-8111-111111111111",
      requestId: "22222222-2222-4222-8222-222222222222",
      providerId: "33333333-3333-4333-8333-333333333333",
      modelId: "test-model",
      reasoningPreset: "low",
      attachments: [file],
    });
    expect(parsed.attachments?.[0]?.text).toBe(file.text);
  });

  it("truncates oversized file text", () => {
    const [clean] = sanitizeAttachments([{ ...file, text: "x".repeat(30_000) }]);
    expect(clean.text).toHaveLength(20_000);
  });

  it("keeps valid images and rejects oversized image payloads", () => {
    const png = `data:image/png;base64,${"A".repeat(2_400_000)}`;
    expect(() =>
      sanitizeAttachments([
        {
          id: "image-1",
          kind: "image",
          name: "photo.png",
          mimeType: "image/png",
          size: 2_400_000,
          dataUrl: png,
        },
      ]),
    ).toThrow(ApiError);

    const small = sanitizeAttachments([
      {
        id: "image-2",
        kind: "image",
        name: "photo.png",
        mimeType: "image/png",
        size: 12,
        dataUrl: "data:image/png;base64,AAAA",
      },
    ]);
    expect(small).toHaveLength(1);
  });

  it("drops unsupported image data URLs", () => {
    expect(
      sanitizeAttachments([
        {
          id: "image-3",
          kind: "image",
          name: "vector.svg",
          mimeType: "image/svg+xml",
          size: 12,
          dataUrl: "data:image/svg+xml;base64,AAAA",
        },
      ]),
    ).toHaveLength(0);
  });
});

describe("request parsing hardening", () => {
  it("rejects malformed percent-encoding in route segments", () => {
    const req = { url: "/api/chat/%E0%A4%A" } as unknown as VercelRequest;
    try {
      getRouteSegments(req);
      throw new Error("expected getRouteSegments to throw");
    } catch (error) {
      expect(error).toBeInstanceOf(ApiError);
      expect((error as ApiError).code).toBe("invalid_path");
    }
  });

  it("applies the route limit to pre-parsed JSON bodies", async () => {
    const req = {
      body: { payload: "x".repeat(500) },
    } as unknown as VercelRequest;
    await expect(readJsonBody(req, 100)).rejects.toMatchObject({
      code: "payload_too_large",
    });
  });

  it("accepts pre-parsed JSON bodies under the limit", async () => {
    const req = { body: { ok: true } } as unknown as VercelRequest;
    await expect(readJsonBody(req, 1_000)).resolves.toEqual({ ok: true });
  });
});

describe("secret redaction additions", () => {
  it("redacts new Supabase secret keys and raw API key headers", () => {
    expect(redactSecrets("sb_secret_abcdefghijklmnop")).toBe("[redacted]");
    expect(redactSecrets("sb_publishable_abcdefghijkl")).toBe("[redacted]");
    expect(redactSecrets("x-api-key: abcdefghijklmnop")).toContain("[redacted]");
    expect(redactSecrets("x-goog-api-key=abcdefghijklmnop")).toContain(
      "[redacted]",
    );
  });
});
