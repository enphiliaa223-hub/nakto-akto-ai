import type {
  MessageAttachment,
  ReasoningPreset,
  TokenCategory,
  TokenCategoryChoice,
} from "../../shared/types";

/**
 * Client mirror of the server budgets. It powers the pre-send estimate only;
 * the server remains the authority and can reject anything it considers too
 * expensive. tests/token-budget.test.ts keeps both copies in sync.
 */
export const TOKEN_CATEGORY_LABELS: Record<TokenCategoryChoice, string> = {
  auto: "Auto",
  chat: "Chat",
  code: "Kode",
  analysis: "Analisis",
  document: "Dokumen",
  image: "Gambar",
};

export const TOKEN_CATEGORY_OPTIONS: Array<{
  value: TokenCategoryChoice;
  label: string;
  description: string;
}> = [
  {
    value: "auto",
    label: "Auto",
    description: "Deteksi lokal tanpa token. Kategori termurah yang cocok.",
  },
  {
    value: "chat",
    label: "Chat",
    description: "Tanya jawab singkat. Riwayat dan output paling kecil.",
  },
  {
    value: "code",
    label: "Kode",
    description: "Debug, refactor, atau menulis kode.",
  },
  {
    value: "analysis",
    label: "Analisis",
    description: "Penjelasan, perbandingan, riset, dan jawaban panjang.",
  },
  {
    value: "document",
    label: "Dokumen",
    description: "Lampiran teks atau pertanyaan tentang file.",
  },
  {
    value: "image",
    label: "Gambar",
    description: "Analisis foto. Gambar tetap memakai token vision.",
  },
];

export const DEFAULT_TOKEN_BUDGET = {
  daily: 30_000,
  monthly: 400_000,
} as const;

export const TOKEN_BUDGET_LIMITS = {
  daily: { min: 1_000, max: 5_000_000 },
  monthly: { min: 1_000, max: 50_000_000 },
} as const;

const CHARS_PER_TOKEN = 3.6;
const IMAGE_TOKEN_ESTIMATE = 1_000;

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

const HISTORY_TOKEN_BUDGET: Record<ReasoningPreset, number> = {
  low: 2_500,
  high: 5_000,
  max: 10_000,
};

const OUTPUT_TOKEN_CAP: Record<ReasoningPreset, number> = {
  low: 768,
  high: 1_536,
  max: 3_072,
};

const CODE_HINTS =
  /\b(kode|code|function|fungsi|bug|error|exception|typescript|javascript|python|react|vue|svelte|node|sql|regex|css|html|api|debug|refactor|compile|stack\s?trace|component|script|program|database|query|types?cript|json|yaml|docker|git)\b/i;
const ANALYSIS_HINTS =
  /\b(analisis|analy[sz]e|analysis|bandingkan|compare|perbandingan|strategi|strategy|riset|research|jelaskan|explain|mengapa|kenapa|why|dampak|impact|kelebihan|kekurangan|pros?|cons?|rekomendasi|recommend|rangkum|summarize|ringkas|evaluasi|evaluate|rencana|plan)\b/i;

export function estimateTokens(text: string): number {
  return Math.ceil(text.length / CHARS_PER_TOKEN);
}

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
): TokenCategory {
  if (choice && choice !== "auto") return choice;
  return classifyTokenCategory(content, attachments);
}

export function attachmentInputTokens(
  attachments: MessageAttachment[] | undefined,
): number {
  if (!attachments?.length) return 0;
  let total = 0;
  for (const item of attachments) {
    if (item.kind === "image") total += IMAGE_TOKEN_ESTIMATE;
    else if (item.text) total += estimateTokens(item.text);
  }
  return total;
}

export function newestInputTokens(
  content: string,
  attachments: MessageAttachment[] | undefined,
): number {
  return estimateTokens(content) + attachmentInputTokens(attachments);
}

export function categoryTokenBudget(
  category: TokenCategory,
  preset: ReasoningPreset,
): { category: TokenCategory; historyTokens: number; maxOutputTokens: number } {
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

export function clampBudget(
  value: number,
  kind: "daily" | "monthly",
  fallback: number,
): number {
  const limits = TOKEN_BUDGET_LIMITS[kind];
  if (!Number.isFinite(value)) return fallback;
  return Math.min(limits.max, Math.max(limits.min, Math.floor(value)));
}

export function budgetPreset(
  daily: number,
  monthly: number,
): "saver" | "balanced" | "quality" | "custom" {
  if (daily === 30_000 && monthly === 400_000) return "saver";
  if (daily === 80_000 && monthly === 1_200_000) return "balanced";
  if (daily === 200_000 && monthly === 3_000_000) return "quality";
  return "custom";
}
