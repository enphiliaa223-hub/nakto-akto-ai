import { describe, expect, it } from "vitest";
import { redactSecrets } from "../server/redact";

describe("secret redaction", () => {
  it("redacts common provider key formats", () => {
    expect(redactSecrets("key sk-abcdefghijklmnop1234")).toBe("key [redacted]");
    expect(redactSecrets("key sk-ant-abcdefghijklmnop")).toBe("key [redacted]");
    expect(redactSecrets("key AIza1234567890abcdefghijklmnop")).toBe("key [redacted]");
  });

  it("redacts labeled values but keeps the label", () => {
    expect(redactSecrets("api_key=super-secret-value")).toBe("api_key=[redacted]");
    expect(redactSecrets("token: abcdefghijk")).toBe("token: [redacted]");
    expect(redactSecrets("key=abcdefghijkl")).toBe("key=[redacted]");
  });

  it("redacts bearer headers", () => {
    expect(redactSecrets("Authorization: Bearer abcdefghijkl")).toContain("[redacted]");
  });

  it("removes NUL bytes and collapses whitespace", () => {
    expect(redactSecrets("hello\u0000   world\n\nagain")).toBe("hello world again");
  });

  it("caps the returned length", () => {
    const result = redactSecrets("x".repeat(800), 20);
    expect(result.length).toBe(20);
    expect(result.endsWith("…")).toBe(true);
  });
});
