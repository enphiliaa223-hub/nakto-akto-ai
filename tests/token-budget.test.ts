import { describe, expect, it } from "vitest";
import type {
  MessageAttachment,
  ReasoningPreset,
  TokenCategory,
} from "../shared/types";
import {
  categoryTokenBudget as serverBudget,
  classifyTokenCategory as serverClassify,
  newestInputTokens as serverNewest,
} from "../server/tokens.js";
import {
  categoryTokenBudget as clientBudget,
  classifyTokenCategory as clientClassify,
  newestInputTokens as clientNewest,
} from "../src/lib/token-budget";

const CATEGORIES: TokenCategory[] = [
  "chat",
  "code",
  "analysis",
  "document",
  "image",
];
const PRESETS: ReasoningPreset[] = ["low", "high", "max"];

describe("token category budgets", () => {
  it("keeps the server and client copies identical", () => {
    for (const category of CATEGORIES) {
      for (const preset of PRESETS) {
        expect(clientBudget(category, preset)).toEqual(
          serverBudget(category, preset),
        );
      }
    }
  });

  it("is always cheaper than the provider defaults", () => {
    for (const category of CATEGORIES) {
      const budget = serverBudget(category, "max");
      expect(budget.historyTokens).toBeLessThanOrEqual(7_000);
      expect(budget.maxOutputTokens).toBeLessThanOrEqual(1_536);
    }
  });

  it("classifies attachments before text", () => {
    const image: MessageAttachment[] = [
      {
        id: "1",
        kind: "image",
        name: "photo.jpg",
        mimeType: "image/jpeg",
        size: 100,
      },
    ];
    const file: MessageAttachment[] = [
      {
        id: "2",
        kind: "file",
        name: "notes.txt",
        mimeType: "text/plain",
        size: 100,
        text: "hello",
      },
    ];
    expect(serverClassify("write a function", image)).toBe("image");
    expect(serverClassify("write a function", file)).toBe("document");
    expect(clientClassify("write a function", image)).toBe("image");
    expect(clientClassify("write a function", file)).toBe("document");
  });

  it("classifies short questions, code, and analysis without a model call", () => {
    expect(serverClassify("halo, apa kabar?", undefined)).toBe("chat");
    expect(serverClassify("debug this React component", undefined)).toBe("code");
    expect(
      serverClassify("bandingkan strategi ini dan jelaskan risikonya", undefined),
    ).toBe("analysis");
    expect(serverClassify("x".repeat(1_300), undefined)).toBe("analysis");
    expect(clientClassify("x".repeat(1_300), undefined)).toBe("analysis");
  });

  it("counts images and file text in the newest-turn estimate", () => {
    const attachments: MessageAttachment[] = [
      {
        id: "1",
        kind: "image",
        name: "photo.jpg",
        mimeType: "image/jpeg",
        size: 100,
      },
      {
        id: "2",
        kind: "file",
        name: "notes.txt",
        mimeType: "text/plain",
        size: 360,
        text: "a".repeat(360),
      },
    ];
    expect(serverNewest("abcd", attachments)).toBe(1_102);
    expect(clientNewest("abcd", attachments)).toBe(1_102);
  });
});
