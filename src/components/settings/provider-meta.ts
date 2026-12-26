import type {
  ProviderTestStatus,
  ProviderType,
} from "../../../shared/types";
import type { PillTone } from "./SettingsUI";

const TEST_STATUS: Record<
  ProviderTestStatus,
  { label: string; tone: PillTone }
> = {
  connected: { label: "Connected", tone: "success" },
  invalid_credentials: { label: "Invalid credentials", tone: "danger" },
  invalid_endpoint: { label: "Invalid endpoint", tone: "danger" },
  provider_unavailable: { label: "Provider unavailable", tone: "warning" },
  model_unavailable: { label: "Model unavailable", tone: "warning" },
  rate_limited: { label: "Rate limited", tone: "warning" },
  configuration_incomplete: { label: "Incomplete", tone: "warning" },
  inconclusive: { label: "Inconclusive", tone: "muted" },
};

export function testStatusMeta(
  status: ProviderTestStatus | null | undefined,
): { label: string; tone: PillTone } | null {
  if (!status) return null;
  return TEST_STATUS[status] ?? { label: "Unknown", tone: "muted" };
}

export type ProviderPreset = {
  id: string;
  label: string;
  type: ProviderType;
  name: string;
  baseUrl: string;
  note: string;
};

/**
 * Ready-made endpoints for popular providers. Every entry is a plain HTTPS
 * OpenAI-compatible endpoint except the three native integrations, which have
 * their own request shapes on the server. The base URL is editable, so a
 * provider that is not listed still works by choosing "Custom".
 */
export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: "openrouter",
    label: "OpenRouter",
    type: "openrouter",
    name: "OpenRouter",
    baseUrl: "",
    note: "One key, hundreds of models. Native model metadata.",
  },
  {
    id: "openai",
    label: "OpenAI",
    type: "openai",
    name: "OpenAI",
    baseUrl: "",
    note: "Direct OpenAI platform access.",
  },
  {
    id: "anthropic",
    label: "Anthropic",
    type: "anthropic",
    name: "Anthropic",
    baseUrl: "",
    note: "Claude models with extended thinking budgets.",
  },
  {
    id: "google",
    label: "Gemini",
    type: "google",
    name: "Google Gemini",
    baseUrl: "",
    note: "Google Gemini API with native thinking budgets.",
  },
  {
    id: "groq",
    label: "Groq",
    type: "openai-compatible",
    name: "Groq",
    baseUrl: "https://api.groq.com/openai/v1",
    note: "Very fast open models on Groq LPUs.",
  },
  {
    id: "deepseek",
    label: "DeepSeek",
    type: "openai-compatible",
    name: "DeepSeek",
    baseUrl: "https://api.deepseek.com/v1",
    note: "DeepSeek chat and reasoner models.",
  },
  {
    id: "mistral",
    label: "Mistral",
    type: "openai-compatible",
    name: "Mistral",
    baseUrl: "https://api.mistral.ai/v1",
    note: "Mistral open-weight and commercial models.",
  },
  {
    id: "xai",
    label: "xAI Grok",
    type: "openai-compatible",
    name: "xAI",
    baseUrl: "https://api.x.ai/v1",
    note: "Grok models through the xAI API.",
  },
  {
    id: "together",
    label: "Together",
    type: "openai-compatible",
    name: "Together AI",
    baseUrl: "https://api.together.xyz/v1",
    note: "Hosted open-weight models.",
  },
  {
    id: "fireworks",
    label: "Fireworks",
    type: "openai-compatible",
    name: "Fireworks AI",
    baseUrl: "https://api.fireworks.ai/inference/v1",
    note: "Serverless open-weight inference.",
  },
  {
    id: "cerebras",
    label: "Cerebras",
    type: "openai-compatible",
    name: "Cerebras",
    baseUrl: "https://api.cerebras.ai/v1",
    note: "Wafer-scale inference for open models.",
  },
  {
    id: "perplexity",
    label: "Perplexity",
    type: "openai-compatible",
    name: "Perplexity",
    baseUrl: "https://api.perplexity.ai",
    note: "Search-grounded models. Add model IDs manually.",
  },
  {
    id: "custom",
    label: "Custom",
    type: "openai-compatible",
    name: "",
    baseUrl: "",
    note: "Any HTTPS endpoint that implements OpenAI chat completions.",
  },
];

export const PROVIDER_TYPE_HINTS: Record<ProviderType, string> = {
  openrouter:
    "One key for many models. OpenRouter model metadata powers reasoning, pricing, and context details.",
  openai: "Direct OpenAI platform access with native reasoning effort support.",
  "openai-compatible":
    "Any HTTPS endpoint that implements the OpenAI chat completions API.",
  anthropic: "Direct Anthropic access with extended thinking budgets.",
  google: "Google Gemini API access with native thinking budgets.",
};

export const PROVIDER_BASE_URL_PLACEHOLDERS: Record<ProviderType, string> = {
  openrouter: "https://openrouter.ai/api/v1",
  openai: "https://api.openai.com/v1",
  "openai-compatible": "https://your-provider.example.com/v1",
  anthropic: "https://api.anthropic.com",
  google: "https://generativelanguage.googleapis.com/v1beta",
};
