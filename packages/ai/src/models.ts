import type { AiCapabilities, AiProvider } from '@galley/shared';

interface CapabilityRule {
  provider: AiProvider | null;
  pattern: RegExp;
  capabilities: AiCapabilities;
}

/** Defaults for a model this table does not know: tools yes, images no, a modest window. */
export const UNKNOWN_MODEL_CAPABILITIES: AiCapabilities = {
  vision: false,
  tools: true,
  contextTokens: 32_000,
  promptCache: false,
};

// First match wins. Model names are matched loosely: providers add dates and
// suffixes, and the same family keeps its capabilities across them.
const RULES: CapabilityRule[] = [
  {
    provider: 'anthropic',
    pattern: /^claude-/,
    capabilities: { vision: true, tools: true, contextTokens: 200_000, promptCache: true },
  },
  {
    provider: 'openai',
    pattern: /^(gpt-4o|gpt-4\.1|gpt-5|o[134])/,
    capabilities: { vision: true, tools: true, contextTokens: 128_000, promptCache: true },
  },
  {
    provider: 'mistral',
    pattern: /^(pixtral|mistral-(large|medium|small)-(2[5-9]|latest))/,
    capabilities: { vision: true, tools: true, contextTokens: 128_000, promptCache: false },
  },
  {
    provider: 'mistral',
    pattern: /./,
    capabilities: { vision: false, tools: true, contextTokens: 32_000, promptCache: false },
  },
  // Local models served through an OpenAI-compatible endpoint (Ollama, vLLM, LM Studio).
  {
    provider: null,
    pattern: /(llava|vision|-vl\b|qwen2\.5vl|qwen3-vl|gemma3|llama3\.2-vision|minicpm-v)/i,
    capabilities: { vision: true, tools: true, contextTokens: 32_000, promptCache: false },
  },
];

/** Models that think before they answer: Claude from version 5 on, OpenAI's o series and GPT-5 on. */
const THINKING: Partial<Record<AiProvider, RegExp>> = {
  anthropic: /^claude-[a-z]+-([5-9]|\d{2})(?!\d)/,
  openai: /^(o\d|gpt-([5-9]|\d{2}))(?!\d)/,
};

/**
 * Cap on the output of one model call. `answerTokens` is what the answer needs;
 * for a model that thinks, its thinking counts in the same limit and may use it
 * up before the first word, so the cap leaves room for both.
 */
export function maxOutputTokensFor(
  provider: AiProvider,
  model: string,
  answerTokens: number,
): number {
  return THINKING[provider]?.test(model) === true ? answerTokens + 24_000 : answerTokens;
}

/**
 * Capabilities of a model (SPEC §6.8), from a table of known families, then
 * the instance's overrides, then prudent defaults.
 */
export function capabilitiesOf(
  provider: AiProvider,
  model: string,
  overrides: Partial<AiCapabilities> = {},
): AiCapabilities {
  const rule = RULES.find(
    (candidate) =>
      (candidate.provider === null || candidate.provider === provider) &&
      candidate.pattern.test(model),
  );
  return { ...(rule?.capabilities ?? UNKNOWN_MODEL_CAPABILITIES), ...overrides };
}
