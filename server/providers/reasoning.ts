import type {
  ModelCapabilities,
  ProviderModel,
  ProviderType,
  ReasoningPreset,
} from "../../shared/types.js";
import type { ProviderRecord, ReasoningResult } from "./types.js";

const OPENAI_REASONING = /^(o[134](?:-|$)|gpt-5)/i;
const OPENAI_VISION = /(gpt-4o|gpt-4\.1|gpt-5|o[34](?:-|$))/i;
const ANTHROPIC_REASONING = /(claude-3[.-]7|claude-(?:sonnet|opus|haiku)-4|claude-4)/i;
const GOOGLE_REASONING = /(gemini-2\.5|gemini-3)/i;

const OPENROUTER_HIGH_EFFORTS = ["low", "medium", "high", "max"];

export function heuristicCapabilities(
  type: ProviderType,
  modelId: string,
  options: { supportsReasoning?: boolean } = {},
): ModelCapabilities {
  switch (type) {
    case "openrouter": {
      const reasoning = options.supportsReasoning === true;
      return {
        reasoning,
        reasoningMode: reasoning ? "openrouter-effort" : "none",
        reasoningNote: reasoning
          ? "Reasoning is enabled by the provider override; effort support is not verified."
          : "Reasoning effort is not verified for this model. Refresh the catalog to check support.",
        vision: false,
        tools: false,
        streaming: true,
      };
    }
    case "openai": {
      const reasoning = OPENAI_REASONING.test(modelId);
      return {
        reasoning,
        reasoningMode: reasoning ? "openai-effort" : "none",
        reasoningNote: reasoning
          ? "Uses OpenAI's documented reasoning effort parameter."
          : "This model does not expose configurable reasoning effort.",
        vision: OPENAI_VISION.test(modelId),
        tools: false,
        streaming: true,
      };
    }
    case "anthropic": {
      const reasoning = ANTHROPIC_REASONING.test(modelId);
      return {
        reasoning,
        reasoningMode: reasoning ? "anthropic-budget" : "none",
        reasoningNote: reasoning
          ? "Uses Anthropic extended thinking with a token budget."
          : "Extended thinking is not supported by this model.",
        vision: true,
        tools: false,
        streaming: true,
      };
    }
    case "google": {
      const reasoning = GOOGLE_REASONING.test(modelId);
      return {
        reasoning,
        reasoningMode: reasoning ? "google-budget" : "none",
        reasoningNote: reasoning
          ? "Uses Gemini thinking budgets."
          : "Thinking control is not verified for this model.",
        vision: true,
        tools: false,
        streaming: true,
      };
    }
    case "openai-compatible": {
      const reasoning = options.supportsReasoning === true;
      return {
        reasoning,
        reasoningMode: reasoning ? "openai-effort" : "none",
        reasoningNote: reasoning
          ? "Sends reasoning_effort based on the provider-level capability override."
          : "Reasoning support is disabled. Enable it in provider settings only if the API documents support.",
        vision: false,
        tools: false,
        streaming: true,
      };
    }
  }
}

export function manualModel(
  provider: ProviderRecord,
  modelId: string,
): ProviderModel {
  const capabilities = heuristicCapabilities(provider.type, modelId, {
    supportsReasoning: provider.supports_reasoning ?? false,
  });
  return {
    id: modelId,
    name: modelId,
    providerId: provider.id,
    providerName: provider.name,
    providerType: provider.type,
    capabilities,
    source: "manual",
  };
}

export function modelForRequest(
  provider: ProviderRecord,
  modelId: string,
): ProviderModel | null {
  return (
    provider.models_cache?.find((model) => model.id === modelId) ??
    (provider.manual_models?.includes(modelId)
      ? manualModel(provider, modelId)
      : null)
  );
}

function supportedEffortsFor(model: ProviderModel): string[] | null {
  if (model.supportedReasoningEfforts?.length) {
    return model.supportedReasoningEfforts.map((effort) => effort.toLowerCase());
  }
  if (model.providerType === "openrouter" && model.capabilities.reasoning) {
    return OPENROUTER_HIGH_EFFORTS;
  }
  return null;
}

export function resolveReasoning(
  provider: ProviderRecord,
  modelId: string,
  preset: ReasoningPreset,
): ReasoningResult {
  const model = modelForRequest(provider, modelId);
  const capabilities =
    model?.capabilities ??
    heuristicCapabilities(provider.type, modelId, {
      supportsReasoning: provider.supports_reasoning ?? false,
    });

  if (!capabilities.reasoning) {
    return {
      params: {},
      applied: false,
      mode: "none",
      note:
        capabilities.reasoningNote ??
        "The selected model does not support configurable reasoning effort.",
    };
  }

  switch (capabilities.reasoningMode) {
    case "openrouter-effort": {
      const supported = supportedEffortsFor(
        model ?? manualModel(provider, modelId),
      );
      if (supported && !supported.includes(preset)) {
        return {
          params: {},
          applied: false,
          mode: "openrouter-effort",
          note: `This model does not list the ${preset.toUpperCase()} reasoning level as supported. No reasoning parameter was sent.`,
        };
      }
      return {
        params: { reasoning: { effort: preset, exclude: true } },
        applied: true,
        mode: "openrouter-effort",
      };
    }
    case "openai-effort": {
      const effort = preset === "low" ? "low" : preset === "high" ? "medium" : "high";
      return {
        params: { reasoning_effort: effort },
        applied: true,
        mode: "openai-effort",
        note:
          preset === "max"
            ? "MAX maps to the provider's highest documented effort (high)."
            : preset === "high"
              ? "HIGH maps to the balanced medium effort supported by this API."
              : undefined,
      };
    }
    case "anthropic-budget": {
      const budget = preset === "low" ? 1024 : preset === "high" ? 4096 : 12_000;
      return {
        params: { thinking: { type: "enabled", budget_tokens: budget } },
        applied: true,
        mode: "anthropic-budget",
        maxTokens: budget + 4096,
        note: `${preset.toUpperCase()} maps to a ${budget.toLocaleString()} token extended-thinking budget.`,
      };
    }
    case "google-budget": {
      const budget = preset === "low" ? 1024 : preset === "high" ? 8192 : 24_576;
      return {
        params: { thinkingConfig: { thinkingBudget: budget } },
        applied: true,
        mode: "google-budget",
        maxTokens: 32_768,
        note: `${preset.toUpperCase()} maps to a ${budget.toLocaleString()} token thinking budget.`,
      };
    }
    default:
      return {
        params: {},
        applied: false,
        mode: "none",
        note: "Reasoning controls are not supported for this model.",
      };
  }
}
