import { beforeEach, describe, expect, it } from "vitest";
import { ApiError } from "../server/errors";
import { normalizeBaseUrl } from "../server/providers/url";

describe("provider URL validation", () => {
  beforeEach(() => {
    delete process.env.ALLOW_INSECURE_PROVIDER_URLS;
    delete process.env.ALLOW_PRIVATE_PROVIDER_HOSTS;
  });

  it("uses documented defaults per provider type", () => {
    expect(normalizeBaseUrl("openrouter", null)).toBe(
      "https://openrouter.ai/api/v1",
    );
    expect(normalizeBaseUrl("openai", undefined)).toBe(
      "https://api.openai.com/v1",
    );
    expect(normalizeBaseUrl("anthropic", null)).toBe("https://api.anthropic.com");
    expect(normalizeBaseUrl("google", null)).toBe(
      "https://generativelanguage.googleapis.com/v1beta",
    );
  });

  it("requires a URL for OpenAI-compatible providers", () => {
    expect(() => normalizeBaseUrl("openai-compatible", null)).toThrow(ApiError);
    try {
      normalizeBaseUrl("openai-compatible", null);
    } catch (error) {
      expect((error as ApiError).code).toBe("base_url_required");
    }
  });

  it("rejects insecure remote endpoints", () => {
    expect(() => normalizeBaseUrl("openai", "http://api.openai.com/v1")).toThrow(
      /HTTPS/i,
    );
  });

  it("rejects private and loopback hosts", () => {
    expect(() => normalizeBaseUrl("openai-compatible", "https://localhost/v1")).toThrow(
      /Private/i,
    );
    expect(() => normalizeBaseUrl("openai-compatible", "https://127.0.0.1/v1")).toThrow(
      /Private/i,
    );
    expect(() => normalizeBaseUrl("openai-compatible", "https://192.168.1.4/v1")).toThrow(
      /Private/i,
    );
    expect(() => normalizeBaseUrl("openai-compatible", "https://metadata.internal/v1")).toThrow(
      /Private/i,
    );
  });

  it("rejects embedded credentials and strips query/hash", () => {
    expect(() =>
      normalizeBaseUrl("openai-compatible", "https://user:pass@example.com/v1"),
    ).toThrow(/credentials/i);

    expect(
      normalizeBaseUrl(
        "openai-compatible",
        "https://example.com/v1/?secret=yes#fragment",
      ),
    ).toBe("https://example.com/v1");
  });

  it("allows explicit local HTTP only when the environment opts in", () => {
    process.env.ALLOW_INSECURE_PROVIDER_URLS = "true";
    expect(
      normalizeBaseUrl("openai-compatible", "http://localhost:11434/v1"),
    ).toBe("http://localhost:11434/v1");
  });

  it("allows private hosts only with an explicit opt-in", () => {
    process.env.ALLOW_PRIVATE_PROVIDER_HOSTS = "true";
    expect(
      normalizeBaseUrl("openai-compatible", "https://192.168.1.4/v1"),
    ).toBe("https://192.168.1.4/v1");
  });

  it("rejects malformed URLs", () => {
    expect(() => normalizeBaseUrl("openai", "not a url")).toThrow(/not valid/i);
  });
});
