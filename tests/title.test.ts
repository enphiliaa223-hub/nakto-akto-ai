import { describe, expect, it } from "vitest";
import { deriveTitle } from "../server/chat";

describe("conversation title generation", () => {
  it("strips common markdown markers", () => {
    expect(deriveTitle("# Hello **world**")).toBe("Hello world");
    expect(deriveTitle("> quoted `code`")).toBe("quoted code");
  });

  it("returns a fallback for empty input", () => {
    expect(deriveTitle("")).toBe("New conversation");
    expect(deriveTitle("   \n\t ")).toBe("New conversation");
    expect(deriveTitle("###")).toBe("New conversation");
  });

  it("collapses whitespace", () => {
    expect(deriveTitle("one\n\n two\tthree")).toBe("one two three");
  });

  it("limits the title to roughly 52 characters on word boundaries", () => {
    const content =
      "This is a deliberately long opening sentence that should be shortened before it becomes the conversation title.";
    const title = deriveTitle(content);
    expect(title.length).toBeLessThanOrEqual(52);
    expect(title.startsWith("This is a deliberately")).toBe(true);
    expect(content.startsWith(title)).toBe(true);
  });

  it("hard-caps a single very long word", () => {
    const title = deriveTitle("x".repeat(120));
    expect(title.length).toBe(52);
  });
});
