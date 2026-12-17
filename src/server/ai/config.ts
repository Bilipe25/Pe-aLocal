import 'server-only';

import { getCloudflareContext } from '@opennextjs/cloudflare';

import { DEFAULT_TEXT_MODEL } from '@/domain/ai/models';

export type AiProviderName = 'workers-ai' | 'openai-compatible' | 'disabled';

export interface AiConfig {
  provider: AiProviderName;
  textModel: string;
  /** AI Gateway da Cloudflare (cache, limites e painel de custo). Opcional. */
  gatewayId: string | null;
  /** Teto diário de neurons do Workers AI para a conta (franquia: 10.000). */
  dailyNeuronBudget: number;
  openAiCompatible: { baseUrl: string; apiKey: string } | null;
}

type AiEnv = Partial<
  Record<
    | 'AI_PROVIDER'
    | 'AI_TEXT_MODEL'
    | 'AI_GATEWAY_ID'
    | 'AI_DAILY_NEURON_BUDGET'
    | 'AI_OPENAI_BASE_URL'
    | 'AI_OPENAI_API_KEY',
    string
  >
>;

function readEnv(): AiEnv & { AI?: Ai } {
  try {
    const { env } = getCloudflareContext();
    return { ...(process.env as AiEnv), ...(env as unknown as AiEnv & { AI?: Ai }) };
  } catch {
    return process.env as AiEnv;
  }
}

/**
 * Configuração da IA vinda das variáveis de ambiente. Trocar de provedor ou
 * modelo é só mudar `AI_PROVIDER` / `AI_TEXT_MODEL` (sem mexer no código).
 */
export function readAiConfig(source: AiEnv = readEnv()): AiConfig {
  const provider = (source.AI_PROVIDER ?? 'workers-ai').trim() as AiProviderName;
  const budget = Number(source.AI_DAILY_NEURON_BUDGET ?? 9000);
  const baseUrl = source.AI_OPENAI_BASE_URL?.trim();
  const apiKey = source.AI_OPENAI_API_KEY?.trim();
  return {
    provider: ['workers-ai', 'openai-compatible', 'disabled'].includes(provider)
      ? provider
      : 'disabled',
    textModel: source.AI_TEXT_MODEL?.trim() || DEFAULT_TEXT_MODEL,
    gatewayId: source.AI_GATEWAY_ID?.trim() || null,
    dailyNeuronBudget: Number.isFinite(budget) && budget >= 0 ? budget : 9000,
    openAiCompatible: baseUrl && apiKey ? { baseUrl: baseUrl.replace(/\/+$/, ''), apiKey } : null,
  };
}

export function getAiBinding(): Ai | null {
  try {
    const { env } = getCloudflareContext();
    return (env as unknown as { AI?: Ai }).AI ?? null;
  } catch {
    return null;
  }
}
