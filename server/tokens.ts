import type {
  MessageAttachment,
  ReasoningPreset,
  TokenCategory,
  TokenCategoryChoice,
} from "../shared/types.js";
import type { ChatTurn } from "./providers/types.js";

/**
 * Cheap, provider-agnostic token accounting.
 *
 * Exact tokenisation needs a model-specific tokenizer, which is not worth
 * shipping to a serverless function. Four characters per token is the usual
 * English approximation; using 3.6 over-estimates slightly, which keeps us
 * safely below provider context limits instead of over-shooting them.
 */
const CHARS_PER_TOKEN = 3.6;

export function estimateTokens(text: string): number {
  return Math.ceil(text.length / CHARS_PER_TOKEN);
}

/**
 * How much conversation history to send back to the provider.
 *
 * The old implementation allowed up to 140,000 characters (roughly 39k
 * tokens) on every request, even for "low" reasoning. That is the single
 * biggest source of wasted spend in a long chat, so the window now scales
 * with the reasoning preset the owner picked.
 */
const HISTORY_TOKEN_BUDGET: Record<ReasoningPreset, number> = {
  low: 2_500,
  high: 5_000,
  max: 10_000,
};

/**
 * Upper bound on the number of tokens the model may generate. Without this,
 * OpenAI and OpenRouter models default to their full output limit.
 */
const OUTPUT_TOKEN_CAP: Record<ReasoningPreset, number> = {
  low: 768,
  high: 1_536,
  max: 3_072,
};

export function outputTokenCap(preset: ReasoningPreset): number {
  return OUTPUT_TOKEN_CAP[preset];
}

/**
 * Per-category input budgets. The history budget covers the whole prompt,
 * including the newest message and any file text. This is deliberately much
 * smaller than a provider context window: a long chat should never silently
 * resend everything the owner has ever typed.
 */
const CATEGORY_HISTORY_BUDGET: Record<TokenCategory, number> = {
  chat: 1_800,
  code: 4_000,
  analysis: 7_000,
  document: 7_000,
  image: 3_500,
};

const CATEGORY_OUTPUT_CAP: Record<TokenCategory, number> = {
  chat: 512,
  code: 1_536,
  analysis: 1_536,
  document: 1_024,
  image: 768,
};

/** Rough cost of one image. Real vision pricing varies by model and size. */
const IMAGE_TOKEN_ESTIMATE = 1_000;

export function attachmentInputTokens(
  attachments: MessageAttachment[] | undefined,
): number {
  if (!attachments?.length) return 0;
  let total = 0;
  for (const item of attachments) {
    if (item.kind === "image") {
      total += IMAGE_TOKEN_ESTIMATE;
    } else if (item.text) {
      total += estimateTokens(item.text);
    }
  }
  return total;
}

export function newestInputTokens(
  content: string,
  attachments: MessageAttachment[] | undefined,
): number {
  return estimateTokens(content) + attachmentInputTokens(attachments);
}

export interface CategoryTokenBudget {
  category: TokenCategory;
  historyTokens: number;
  maxOutputTokens: number;
}

export function categoryTokenBudget(
  category: TokenCategory,
  preset: ReasoningPreset,
): CategoryTokenBudget {
  return {
    category,
    historyTokens: Math.min(
      HISTORY_TOKEN_BUDGET[preset],
      CATEGORY_HISTORY_BUDGET[category],
    ),
    maxOutputTokens: Math.min(
      OUTPUT_TOKEN_CAP[preset],
      CATEGORY_OUTPUT_CAP[category],
    ),
  };
}

const CODE_HINTS =
  /\b(kode|code|function|fungsi|bug|error|exception|typescript|javascript|python|react|vue|svelte|node|sql|regex|css|html|api|debug|refactor|compile|stack\s?trace|component|script|program|database|query|types?cript|json|yaml|docker|git)\b/i;
const ANALYSIS_HINTS =
  /\b(analisis|analy[sz]e|analysis|bandingkan|compare|perbandingan|strategi|strategy|riset|research|jelaskan|explain|mengapa|kenapa|why|dampak|impact|kelebihan|kekurangan|pros?|cons?|rekomendasi|recommend|rangkum|summarize|ringkas|evaluasi|evaluate|rencana|plan)\b/i;

/**
 * Zero-token classification. It only chooses a budget; it never calls a model.
 * Ambiguous short questions stay in the cheapest category.
 */
export function classifyTokenCategory(
  content: string,
  attachments: MessageAttachment[] | undefined,
): TokenCategory {
  if (attachments?.some((item) => item.kind === "image")) return "image";
  if (attachments?.some((item) => item.kind === "file")) return "document";
  const text = content.trim();
  if (CODE_HINTS.test(text)) return "code";
  if (ANALYSIS_HINTS.test(text)) return "analysis";
  if (text.length > 1_200) return "analysis";
  return "chat";
}

export function resolveTokenCategory(
  choice: TokenCategoryChoice | undefined,
  content: string,
  attachments: MessageAttachment[] | undefined,
  inherited?: TokenCategory | null,
): TokenCategory {
  if (choice && choice !== "auto") return choice;
  if (inherited) return inherited;
  return classifyTokenCategory(content, attachments);
}

const TRUNCATION_MARKER = "\n…[earlier content trimmed to save tokens]…\n";

function trimText(text: string, maxTokens: number): string {
  const maxChars = Math.floor(maxTokens * CHARS_PER_TOKEN);
  if (text.length <= maxChars) return text;
  const keep = Math.max(200, Math.floor(maxChars * 0.6));
  const tail = Math.max(200, maxChars - keep);
  return `${text.slice(0, keep)}${TRUNCATION_MARKER}${text.slice(-tail)}`;
}

/**
 * Keeps the newest turns that fit in the budget, then trims the oldest kept
 * turn if it still overflows. The newest turn is always preserved so the
 * provider never receives an empty or assistant-first conversation.
 */
export function trimHistory(
  turns: ChatTurn[],
  preset: ReasoningPreset,
  historyBudget?: number,
): ChatTurn[] {
  if (turns.length === 0) return turns;
  const budget = historyBudget ?? HISTORY_TOKEN_BUDGET[preset];
  const kept: ChatTurn[] = [];
  let used = 0;

  for (let index = turns.length - 1; index >= 0; index -= 1) {
    const turn = turns[index];
    const cost = estimateTokens(turn.content) + 4;
    if (kept.length > 0 && used + cost > budget) break;
    kept.push(turn);
    used += cost;
  }

  kept.reverse();

  // Anthropic and Gemini reject conversations that start with an assistant
  // turn, which can happen when the budget cuts mid-conversation.
  const firstUser = kept.findIndex((turn) => turn.role === "user");
  if (firstUser > 0) kept.splice(0, firstUser);

  used = kept.reduce(
    (total, turn) => total + estimateTokens(turn.content) + 4,
    0,
  );

  if (kept.length > 0 && used > budget) {
    const first = kept[0];
    const overflow = used - budget;
    const shortened = trimText(
      first.content,
      Math.max(200, estimateTokens(first.content) - overflow),
    );
    kept[0] = { ...first, content: shortened };
  }

  return kept;
}
