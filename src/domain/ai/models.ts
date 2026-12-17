// =============================================================================
// Modelos de IA: preço e estimativa de consumo
// =============================================================================
//
// O Workers AI cobra em "neurons" (US$ 0,011 por 1.000) e dá 10.000 por dia
// de graça para a conta inteira. Os preços abaixo vêm da página oficial de
// preços e do catálogo de modelos (dez/2026; o qwen3-30b foi
// descontinuado em 20/11/2026) e servem para estimar o gasto antes e depois da chamada.

export interface AiModelPricing {
  inputUsdPerMillion: number;
  outputUsdPerMillion: number;
}

export const USD_PER_THOUSAND_NEURONS = 0.011;

export const WORKERS_AI_PRICING: Record<string, AiModelPricing> = {
  '@cf/google/gemma-4-26b-a4b-it': { inputUsdPerMillion: 0.1, outputUsdPerMillion: 0.3 },
  '@cf/zai-org/glm-4.7-flash': { inputUsdPerMillion: 0.0605, outputUsdPerMillion: 0.4 },
  '@cf/openai/gpt-oss-20b': { inputUsdPerMillion: 0.2, outputUsdPerMillion: 0.3 },
  '@cf/openai/gpt-oss-120b': { inputUsdPerMillion: 0.35, outputUsdPerMillion: 0.75 },
  '@cf/meta/llama-4-scout-17b-16e-instruct': {
    inputUsdPerMillion: 0.27,
    outputUsdPerMillion: 0.85,
  },
  '@cf/mistralai/mistral-small-3.1-24b-instruct': {
    inputUsdPerMillion: 0.351,
    outputUsdPerMillion: 0.555,
  },
  '@cf/ibm-granite/granite-4.0-h-micro': { inputUsdPerMillion: 0.017, outputUsdPerMillion: 0.112 },
};

/** Modelo desconhecido: estima pelo mais caro da lista, para o teto não estourar. */
const UNKNOWN_MODEL_PRICING: AiModelPricing = {
  inputUsdPerMillion: 0.35,
  outputUsdPerMillion: 0.85,
};

/**
 * Padrão escolhido em teste com os textos do painel (dez/2026): bom português,
 * segue as regras e custa ~2-3 neurons por pedido. Alternativa: gpt-oss-20b.
 */
export const DEFAULT_TEXT_MODEL = '@cf/google/gemma-4-26b-a4b-it';

export function modelPricing(model: string): AiModelPricing {
  return WORKERS_AI_PRICING[model] ?? UNKNOWN_MODEL_PRICING;
}

/**
 * Provedor pago sem preço informado: estima alto (US$ 1 / US$ 4 por milhão),
 * para o teto diário em dólar segurar antes do gasto real.
 */
export const DEFAULT_PAID_PRICING: AiModelPricing = {
  inputUsdPerMillion: 1,
  outputUsdPerMillion: 4,
};

/** Custo estimado de uma chamada: neurons (Workers AI) e milionésimos de dólar. */
export function estimateAiUsage(
  model: string,
  inputTokens: number,
  outputTokens: number,
  pricing: AiModelPricing = modelPricing(model),
) {
  const usd =
    (Math.max(0, inputTokens) * pricing.inputUsdPerMillion +
      Math.max(0, outputTokens) * pricing.outputUsdPerMillion) /
    1_000_000;
  return {
    neurons: Math.ceil((usd / USD_PER_THOUSAND_NEURONS) * 1000),
    costMicroUsd: Math.ceil(usd * 1_000_000),
  };
}

/** Português fica perto de 3,5 caracteres por token; arredonda para cima. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 3.5);
}
