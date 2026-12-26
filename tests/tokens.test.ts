import { describe, expect, it } from "vitest";
import { estimateTokens, outputTokenCap, trimHistory } from "../server/tokens.js";
import { normalizeVerificationAnswer } from "../server/verification.js";

describe("token budgeting", () => {
  it("estimates tokens without under-counting long text", () => {
    expect(estimateTokens("")).toBe(0);
    expect(estimateTokens("abcd")).toBe(2);
    expect(estimateTokens("a".repeat(360))).toBe(100);
  });

  it("caps output tokens per reasoning preset", () => {
    expect(outputTokenCap("low")).toBeLessThan(outputTokenCap("high"));
    expect(outputTokenCap("high")).toBeLessThan(outputTokenCap("max"));
  });

  it("keeps the newest turns when the history is too large", () => {
    const turns = Array.from({ length: 40 }, (_, index) => ({
      role: index % 2 === 0 ? ("user" as const) : ("assistant" as const),
      content: "x".repeat(2_000),
    }));
    const trimmed = trimHistory(turns, "low");
    expect(trimmed.length).toBeGreaterThan(0);
    expect(trimmed.length).toBeLessThan(turns.length);
    expect(trimmed[0].role).toBe("user");
    expect(trimmed[trimmed.length - 1]).toEqual(turns[turns.length - 1]);
  });

  it("trims a single oversized turn instead of dropping it", () => {
    const trimmed = trimHistory(
      [{ role: "user" as const, content: "y".repeat(80_000) }],
      "low",
    );
    expect(trimmed).toHaveLength(1);
    expect(trimmed[0].content.length).toBeLessThan(80_000);
    expect(trimmed[0].content).toContain("trimmed");
  });

  it("preserves short conversations untouched", () => {
    const turns = [
      { role: "user" as const, content: "hello" },
      { role: "assistant" as const, content: "hi" },
    ];
    expect(trimHistory(turns, "low")).toEqual(turns);
  });
});

describe("verification answer normalization", () => {
  it("accepts common date formats", () => {
    expect(normalizeVerificationAnswer("2000-12-31")).toBe("2000-12-31");
    expect(normalizeVerificationAnswer("31/12/2000")).toBe("2000-12-31");
    expect(normalizeVerificationAnswer("31-12-2000")).toBe("2000-12-31");
    expect(normalizeVerificationAnswer("31.12.2000")).toBe("2000-12-31");
    expect(normalizeVerificationAnswer("  31/12/2000  ")).toBe("2000-12-31");
  });

  it("rejects malformed or impossible dates", () => {
    expect(normalizeVerificationAnswer("")).toBeNull();
    expect(normalizeVerificationAnswer("hello")).toBeNull();
    expect(normalizeVerificationAnswer("31/02/2000")).toBeNull();
    expect(normalizeVerificationAnswer("2000-13-01")).toBeNull();
    expect(normalizeVerificationAnswer(undefined)).toBeNull();
  });
});
