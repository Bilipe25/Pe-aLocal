import 'server-only';

import { unstable_cache } from 'next/cache';

import { aiDailyLimit } from '@/domain/ai/limits';
import { estimateAiUsage, estimateTokens } from '@/domain/ai/models';
import { getStoreDayRangeUtc, getStoreLocalDate } from '@/lib/time/store-time';
import {
  AiProviderError,
  getAiFallbackProvider,
  getAiProvider,
  readAiConfig,
  type AiProvider,
  type AiTextRequest,
} from '@/server/ai';
import { getDb } from '@/server/database/client';
import { BusinessRuleError, RateLimitError } from '@/server/errors';
import { getRateLimiter, RATE_LIMITS } from '@/server/rate-limit';

// =============================================================================
// Assistente de IA: chamada econômica e controlada
// =============================================================================
//
// Ordem de proteção de cada chamada:
//  1. limite de frequência por pessoa (anti-abuso);
//  2. cache: o mesmo pedido devolve o mesmo texto sem chamar a IA nem gastar cota;
//  3. cota diária da loja (pelo plano, no fuso da loja);
//  4. teto diário de neurons da conta (franquia do Workers AI);
//  5. se o Workers AI falhar ou a franquia acabar, a reserva paga opcional
//     (com teto diário em dólar) responde no lugar;
//  6. registro de uso (tokens, custo, modelo) para acompanhamento.

export interface AiTaskContext {
  tenantId: string;
  storeId: string;
  userId: string;
  timeZone: string;
  entitlement: Parameters<typeof aiDailyLimit>[0];
}

export interface AiQuotaStatus {
  used: number;
  limit: number;
  remaining: number;
}

export interface AiTextTaskResult {
  text: string;
  cached: boolean;
  quota: AiQuotaStatus;
}

const UNAVAILABLE_MESSAGE =
  'O assistente de IA não respondeu agora. Tente de novo em alguns instantes.';

function storeDayStart(timeZone: string, now: Date) {
  return getStoreDayRangeUtc(getStoreLocalDate(now, timeZone), timeZone).start;
}

function utcDayStart(now: Date) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

/** Horário em que a franquia volta (00:00 UTC), no fuso da loja. */
function budgetResetLabel(timeZone: string, now: Date) {
  const next = new Date(utcDayStart(now).getTime() + 86_400_000);
  return new Intl.DateTimeFormat('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone,
  }).format(next);
}

/** Há um provedor de IA configurado neste ambiente? */
export function isAiAvailable() {
  const config = readAiConfig();
  return getAiProvider(config) !== null || getAiFallbackProvider(config) !== null;
}

export async function getAiQuotaStatus(
  context: AiTaskContext,
  now: Date = new Date(),
): Promise<AiQuotaStatus> {
  const limit = aiDailyLimit(context.entitlement);
  const used = await getDb().aiUsageEvent.count({
    where: {
      storeId: context.storeId,
      status: 'SUCCESS',
      createdAt: { gte: storeDayStart(context.timeZone, now) },
    },
  });
  return { used, limit, remaining: Math.max(0, limit - used) };
}

/** Gasto do dia (UTC) com provedores pagos, em milionésimos de dólar. */
async function paidMicroUsdToday(now: Date) {
  const result = await getDb().aiUsageEvent.aggregate({
    where: { provider: { not: 'workers-ai' }, createdAt: { gte: utcDayStart(now) } },
    _sum: { costMicroUsd: true },
  });
  return result._sum.costMicroUsd ?? 0;
}

async function neuronsUsedToday(now: Date) {
  const result = await getDb().aiUsageEvent.aggregate({
    where: { provider: 'workers-ai', createdAt: { gte: utcDayStart(now) } },
    _sum: { neurons: true },
  });
  return result._sum.neurons ?? 0;
}

async function sha256(value: string) {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * Roda um pedido de texto curto. `feature` identifica o uso no registro
 * (ex.: "writing.PRODUCT_DESCRIPTION").
 */
export async function runAiTextTask(
  context: AiTaskContext,
  feature: string,
  request: AiTextRequest,
): Promise<AiTextTaskResult> {
  const config = readAiConfig();
  const primary = getAiProvider(config);
  const fallback = getAiFallbackProvider(config);
  const candidates = [primary, fallback].filter((item): item is AiProvider => item !== null);
  if (candidates.length === 0) {
    throw new BusinessRuleError('O assistente de IA não está disponível neste ambiente.');
  }

  const rate = await getRateLimiter().check({
    identifier: `ai:${context.userId}`,
    ...RATE_LIMITS.aiAssistant,
  });
  if (!rate.allowed) {
    throw new RateLimitError('Muitos pedidos à IA em pouco tempo. Aguarde um minuto.');
  }

  // A chave usa o provedor principal: a resposta da reserva também fica no
  // cache e o mesmo pedido não paga duas vezes.
  const cacheKey = await sha256(
    JSON.stringify({
      feature,
      provider: candidates[0]!.name,
      model: candidates[0]!.model,
      request,
    }),
  );

  let calledProvider = false;
  const run = unstable_cache(
    async () => {
      calledProvider = true;
      const now = new Date();

      const quota = await getAiQuotaStatus(context, now);
      if (quota.remaining <= 0) {
        throw new BusinessRuleError(
          `Você usou os ${quota.limit} pedidos de IA de hoje. A cota renova à meia-noite.`,
        );
      }

      const promptTokens = estimateTokens(request.messages.map((m) => m.content).join('\n'));
      let blockedByBudget = false;

      for (const provider of candidates) {
        const paid = provider.name !== 'workers-ai';
        const pricing = paid ? config.paidPricing : undefined;
        const estimate = estimateAiUsage(provider.model, promptTokens, request.maxTokens, pricing);
        if (paid) {
          const spent = await paidMicroUsdToday(now);
          if (spent + estimate.costMicroUsd > config.paidDailyBudgetUsd * 1_000_000) {
            blockedByBudget = true;
            continue;
          }
        } else {
          const used = await neuronsUsedToday(now);
          if (used + estimate.neurons > config.dailyNeuronBudget) {
            blockedByBudget = true;
            continue;
          }
        }

        const started = Date.now();
        try {
          const result = await provider.generateText(request);
          const usage = estimateAiUsage(
            result.model,
            result.inputTokens,
            result.outputTokens,
            pricing,
          );
          await getDb().aiUsageEvent.create({
            data: {
              tenantId: context.tenantId,
              storeId: context.storeId,
              userId: context.userId,
              feature,
              provider: result.provider,
              model: result.model,
              status: 'SUCCESS',
              inputTokens: result.inputTokens,
              outputTokens: result.outputTokens,
              neurons: paid ? 0 : Math.ceil(result.neurons ?? usage.neurons),
              costMicroUsd: usage.costMicroUsd,
              latencyMs: Date.now() - started,
            },
          });
          return { text: result.text };
        } catch (error) {
          const code = error instanceof AiProviderError ? error.code : 'UNEXPECTED';
          await getDb()
            .aiUsageEvent.create({
              data: {
                tenantId: context.tenantId,
                storeId: context.storeId,
                userId: context.userId,
                feature,
                provider: provider.name,
                model: provider.model,
                status: 'ERROR',
                latencyMs: Date.now() - started,
                errorCode: code,
              },
            })
            .catch(() => undefined);
          console.error('[AI_PROVIDER_ERROR]', { feature, code, model: provider.model });
        }
      }

      if (blockedByBudget) {
        throw new BusinessRuleError(
          `O assistente de IA atingiu o limite de hoje da plataforma. Ele volta às ${budgetResetLabel(context.timeZone, now)}.`,
        );
      }
      throw new BusinessRuleError(UNAVAILABLE_MESSAGE);
    },
    ['ai-text-v1', context.storeId, cacheKey],
    { revalidate: 86_400 },
  );

  const { text } = await run();
  const quota = await getAiQuotaStatus(context);
  return { text, cached: !calledProvider, quota };
}
