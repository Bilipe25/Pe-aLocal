import 'server-only';

import { unstable_cache } from 'next/cache';

import { aiDailyLimit } from '@/domain/ai/limits';
import { estimateAiUsage, estimateTokens } from '@/domain/ai/models';
import { cleanTranscript, estimateVoiceNeurons } from '@/domain/ai/voice';
import { getStoreDayRangeUtc, getStoreLocalDate } from '@/lib/time/store-time';
import {
  AiProviderError,
  getAiFallbackProvider,
  getAiProvider,
  readAiConfig,
  type AiConfig,
  type AiProvider,
  type AiChatMessage,
  type AiTextRequest,
  type AiTextResult,
  type AiToolCall,
  type AiToolDefinition,
} from '@/server/ai';
import { getDb } from '@/server/database/client';
import { BusinessRuleError, RateLimitError } from '@/server/errors';
import { getRateLimiter, RATE_LIMITS } from '@/server/rate-limit';
import { readCachedAnswer, saveCachedAnswer } from '@/server/services/ai-answer-cache.service';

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

/** Rodada extra de uma pergunta que usou ferramentas (não conta na cota da loja). */
export const TOOL_ROUND_SUFFIX = '.tools';
/** Ditado por voz: registrado (custo), mas fora da cota de pedidos do dia. */
export const VOICE_FEATURE = 'assistant.voice';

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
      // As rodadas extras de ferramentas fazem parte da mesma pergunta, e o
      // ditado por voz vira uma pergunta (que já conta).
      NOT: [{ feature: { endsWith: TOOL_ROUND_SUFFIX } }, { feature: VOICE_FEATURE }],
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

type AiCandidates = { config: AiConfig; candidates: AiProvider[] };

/** Provedores disponíveis e limite de frequência por pessoa. */
async function prepareCall(context: AiTaskContext): Promise<AiCandidates> {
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
  return { config, candidates };
}

/**
 * Chave do pedido. Usa o provedor principal: a resposta da reserva também é
 * guardada e o mesmo pedido não paga duas vezes.
 */
async function requestKey(feature: string, provider: AiProvider, request: AiTextRequest) {
  return sha256(
    JSON.stringify({ feature, provider: provider.name, model: provider.model, request }),
  );
}

async function assertQuota(context: AiTaskContext, now: Date) {
  const quota = await getAiQuotaStatus(context, now);
  if (quota.remaining <= 0) {
    throw new BusinessRuleError(
      `Você usou os ${quota.limit} pedidos de IA de hoje. A cota renova à meia-noite.`,
    );
  }
}

/**
 * Tenta os provedores em ordem (respeitando os tetos do dia), entregando o
 * texto aos poucos quando `stream` e o provedor suportam. Registra o uso.
 * Se um provedor falhar antes de mandar texto, o próximo assume.
 */
async function* callProviders(
  context: AiTaskContext,
  feature: string,
  request: AiTextRequest,
  { config, candidates }: AiCandidates,
  stream: boolean,
): AsyncGenerator<string, AiTextResult> {
  const now = new Date();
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
    let sentText = false;
    let result: AiTextResult;
    try {
      if (stream && provider.streamText) {
        const iterator = provider.streamText(request);
        while (true) {
          const step = await iterator.next();
          if (step.done) {
            result = step.value;
            break;
          }
          sentText = true;
          yield step.value;
        }
      } else {
        result = await provider.generateText(request);
        if (result.text) {
          sentText = true;
          yield result.text;
        }
      }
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
      // Com parte do texto já na tela, trocar de provedor misturaria respostas.
      if (sentText) throw new BusinessRuleError(UNAVAILABLE_MESSAGE);
      continue;
    }

    const usage = estimateAiUsage(result.model, result.inputTokens, result.outputTokens, pricing);
    await getDb()
      .aiUsageEvent.create({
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
      })
      .catch((error: unknown) => console.error('[AI_USAGE_LOG_ERROR]', error));
    return result;
  }

  if (blockedByBudget) {
    throw new BusinessRuleError(
      `O assistente de IA atingiu o limite de hoje da plataforma. Ele volta às ${budgetResetLabel(context.timeZone, now)}.`,
    );
  }
  throw new BusinessRuleError(UNAVAILABLE_MESSAGE);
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
  const prepared = await prepareCall(context);
  const cacheKey = await requestKey(feature, prepared.candidates[0]!, request);

  let calledProvider = false;
  const run = unstable_cache(
    async () => {
      calledProvider = true;
      await assertQuota(context, new Date());
      const iterator = callProviders(context, feature, request, prepared, false);
      while (true) {
        const step = await iterator.next();
        if (step.done) return { text: step.value.text };
      }
    },
    ['ai-text-v1', context.storeId, cacheKey],
    { revalidate: 86_400 },
  );

  const { text } = await run();
  const quota = await getAiQuotaStatus(context);
  return { text, cached: !calledProvider, quota };
}

/** Ferramentas de consulta que o modelo pode pedir durante uma resposta. */
export interface AiToolbox {
  definitions: AiToolDefinition[];
  /** Executa uma ferramenta e devolve o resultado em texto curto. */
  execute(call: AiToolCall): Promise<string>;
}

/**
 * Marca no fluxo de texto avisando que uma ferramenta está rodando (a rota
 * transforma em aviso na tela; nunca vai para a resposta).
 */
export const TOOL_STATUS_PREFIX = '\u0000tool:';

/** No máximo 2 rodadas de ferramentas e 4 pedidos por rodada. */
const MAX_TOOL_ROUNDS = 2;
const MAX_TOOL_CALLS_PER_ROUND = 4;

/**
 * Responde em streaming. Com ferramentas, o modelo pode pedir dados antes de
 * responder: as ferramentas rodam aqui (só leitura, na loja do lojista) e o
 * modelo responde com os resultados. Sem pedido de ferramenta, custa o mesmo
 * de uma pergunta comum.
 */
async function* answerWithTools(
  context: AiTaskContext,
  feature: string,
  request: AiTextRequest,
  prepared: AiCandidates,
  toolbox: AiToolbox | undefined,
): AsyncGenerator<string, string> {
  const messages: AiChatMessage[] = [...request.messages];
  let text = '';
  for (let round = 0; ; round += 1) {
    const lastRound = !toolbox || round >= MAX_TOOL_ROUNDS;
    const result: AiTextResult = yield* callProviders(
      context,
      round === 0 ? feature : `${feature}${TOOL_ROUND_SUFFIX}`,
      { ...request, messages, tools: lastRound ? undefined : toolbox.definitions },
      prepared,
      true,
    );
    text += result.text;
    const calls = (result.toolCalls ?? []).slice(0, MAX_TOOL_CALLS_PER_ROUND);
    if (lastRound || calls.length === 0) break;

    messages.push({ role: 'assistant', content: result.text, toolCalls: calls });
    for (const call of calls) {
      yield `${TOOL_STATUS_PREFIX}${call.name}`;
      const output = await toolbox.execute(call).catch((error: unknown) => {
        console.error('[AI_TOOL_ERROR]', call.name, error instanceof Error ? error.message : error);
        return 'Erro ao consultar. Responda com o que já tem e diga que esse dado não veio.';
      });
      messages.push({ role: 'tool', toolCallId: call.id, content: output.slice(0, 3000) });
    }
  }
  if (!text.trim()) throw new BusinessRuleError(UNAVAILABLE_MESSAGE);
  return text;
}

/**
 * Como `runAiTextTask`, mas entrega o texto aos poucos (para o chat). A
 * resposta fica guardada por `cacheTtlSeconds`: a mesma pergunta com os
 * mesmos números volta inteira, na hora, sem gastar cota.
 */
export async function* streamAiTextTask(
  context: AiTaskContext,
  feature: string,
  request: AiTextRequest,
  options: { cacheTtlSeconds: number; tools?: AiToolbox },
): AsyncGenerator<string, AiTextTaskResult & { cacheKey: string }> {
  const prepared = await prepareCall(context);
  const keyed = options.tools ? { ...request, tools: options.tools.definitions } : request;
  const cacheKey = `${feature}:${await requestKey(feature, prepared.candidates[0]!, keyed)}`;

  const cached = await readCachedAnswer(context.storeId, cacheKey);
  if (cached) {
    yield cached.text;
    return {
      text: cached.text,
      cached: true,
      quota: await getAiQuotaStatus(context),
      cacheKey,
    };
  }

  await assertQuota(context, new Date());
  const text = yield* answerWithTools(context, feature, request, prepared, options.tools);
  await saveCachedAnswer({
    tenantId: context.tenantId,
    storeId: context.storeId,
    key: cacheKey,
    feature,
    text,
    ttlSeconds: options.cacheTtlSeconds,
  });
  return { text, cached: false, quota: await getAiQuotaStatus(context), cacheKey };
}

/**
 * Fala → texto para o chat. Usa o primeiro provedor com modelo de voz,
 * respeita o limite por pessoa e o teto de neurons do dia, e registra o uso.
 * Devolve '' quando não houve fala reconhecível.
 */
export async function transcribeVoice(
  context: AiTaskContext,
  audio: Uint8Array,
  prompt?: string,
): Promise<string> {
  const { config, candidates } = await prepareCall(context);
  const provider = candidates.find((candidate) => candidate.transcribe);
  if (!provider?.transcribe) {
    throw new BusinessRuleError('O ditado por voz não está disponível neste ambiente.');
  }
  const now = new Date();
  const neurons = provider.name === 'workers-ai' ? estimateVoiceNeurons(audio.byteLength) : 0;
  if (neurons > 0 && (await neuronsUsedToday(now)) + neurons > config.dailyNeuronBudget) {
    throw new BusinessRuleError(
      `O assistente de IA atingiu o limite de hoje da plataforma. Ele volta às ${budgetResetLabel(context.timeZone, now)}.`,
    );
  }

  const started = Date.now();
  const log = (data: { status: 'SUCCESS' | 'ERROR'; model: string; errorCode?: string }) =>
    getDb()
      .aiUsageEvent.create({
        data: {
          tenantId: context.tenantId,
          storeId: context.storeId,
          userId: context.userId,
          feature: VOICE_FEATURE,
          provider: provider.name,
          model: data.model,
          status: data.status,
          neurons: data.status === 'SUCCESS' ? neurons : 0,
          latencyMs: Date.now() - started,
          ...(data.errorCode ? { errorCode: data.errorCode } : {}),
        },
      })
      .catch((error: unknown) => console.error('[AI_USAGE_LOG_ERROR]', error));

  try {
    const result = await provider.transcribe({ audio, language: 'pt', prompt });
    await log({ status: 'SUCCESS', model: result.model });
    return cleanTranscript(result.text);
  } catch (error) {
    const code = error instanceof AiProviderError ? error.code : 'UNEXPECTED';
    await log({ status: 'ERROR', model: provider.model, errorCode: code });
    console.error('[AI_VOICE_ERROR]', {
      code,
      message: error instanceof Error ? error.message : error,
    });
    throw new BusinessRuleError('Não deu para entender o áudio agora. Tente de novo ou digite.');
  }
}
