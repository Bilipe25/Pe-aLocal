'use server';

import { buildReviewReplyPrompt, cleanReviewReply, firstName } from '@/domain/ai/review-reply';
import { composeDailySummary } from '@/domain/ai/daily-summary';
import { buildDailySummaryPrompt, cleanChatOutput } from '@/domain/ai/store-insights';
import { storeWhatsappUrl } from '@/lib/storefront/whatsapp';
import { getDb } from '@/server/database/client';
import { businessDate } from '@/features/stores/next-business-day';
import { actionError, actionSuccess, ValidationError, type ActionResult } from '@/server/errors';
import { readCachedAnswer, saveCachedAnswer } from '@/server/services/ai-answer-cache.service';
import {
  getAiQuotaStatus,
  runAiTextTask,
  type AiQuotaStatus,
} from '@/server/services/ai-assistant.service';
import { Permission } from '@/server/permissions';
import { requireActiveStoreContext } from '@/server/services/store-context.service';
import { confirmDashboardReviewReply } from '@/server/services/order-review.service';
import {
  dailySummaryKey,
  loadInsightContext,
  readSavedDailySummary,
} from '@/server/services/ai-insights.service';

export interface AiDailySummaryResult {
  text: string;
  /** Quando o resumo foi feito (ISO). */
  generatedAt: string;
  cached: boolean;
  quota: AiQuotaStatus;
}

/** Guardado até o fim do dia local (a chave já leva a data). */
const DAILY_SUMMARY_TTL_SECONDS = 36 * 60 * 60;

/**
 * Resumo do dia. Sem `refresh`, devolve o já feito hoje; com `refresh`, refaz
 * com os números atuais (se a ficha não mudou, volta do cache sem gastar cota).
 */
export async function generateDailySummaryAction(input: {
  refresh?: boolean;
  storeId: string;
}): Promise<ActionResult<AiDailySummaryResult>> {
  try {
    const { task, facts, factsContext } = await loadInsightContext(
      await requireActiveStoreContext(Permission.VIEW_BASIC_REPORTS, input.storeId),
      Boolean(input.refresh),
    );
    const now = new Date();

    if (!input.refresh) {
      const saved = await readSavedDailySummary(
        task.storeId,
        factsContext.schedule,
        factsContext.advanced,
        now,
      );
      if (saved) {
        return actionSuccess({ ...saved, cached: true, quota: await getAiQuotaStatus(task) });
      }
    }

    // Sem pedidos na semana não há o que analisar: responde sem gastar IA.
    if (!facts.hasActivity) {
      return actionSuccess({
        text: 'Ainda não há pedidos nos últimos 7 dias para resumir. Assim que os pedidos chegarem, o resumo mostra como está o movimento e o que merece atenção.',
        generatedAt: now.toISOString(),
        cached: true,
        quota: await getAiQuotaStatus(task),
      });
    }

    const prompt = buildDailySummaryPrompt(facts.text);
    const result = await runAiTextTask(task, 'insights.daily-summary', {
      messages: [{ role: 'system', content: prompt.system }, ...prompt.messages],
      maxTokens: prompt.maxTokens,
      temperature: prompt.temperature,
    });
    const text = composeDailySummary(cleanChatOutput(result.text), facts.summary);

    await saveCachedAnswer({
      tenantId: task.tenantId,
      storeId: task.storeId,
      key: dailySummaryKey(businessDate(factsContext.schedule, now), factsContext.advanced),
      feature: 'insights.daily-summary',
      text,
      ttlSeconds: DAILY_SUMMARY_TTL_SECONDS,
      now,
    });
    return actionSuccess({
      text,
      generatedAt: now.toISOString(),
      cached: result.cached,
      quota: result.quota,
    });
  } catch (error) {
    return actionError(error);
  }
}

/** Cota de hoje, para o painel do assistente aberto de qualquer tela. */
export async function getAssistantQuotaAction(): Promise<ActionResult<AiQuotaStatus>> {
  try {
    const { session, store } = await requireActiveStoreContext(Permission.VIEW_BASIC_REPORTS);
    return actionSuccess(
      await getAiQuotaStatus({
        tenantId: session.tenantId,
        storeId: store.id,
        userId: session.userId,
        timeZone: store.timeZone,
        entitlement: store.entitlement,
      }),
    );
  } catch (error) {
    return actionError(error);
  }
}

// =============================================================================
// Responder avaliação com IA
// =============================================================================

export interface ReviewReplyResult {
  text: string;
  /** Link do WhatsApp do cliente com a mensagem pronta (se o telefone for válido). */
  whatsappUrl: string | null;
  quota: AiQuotaStatus;
}

export async function confirmReviewReplyAction(orderId: string) {
  try {
    if (typeof orderId !== 'string' || orderId.length > 64)
      throw new ValidationError('Avaliação inválida.');
    const { session, store } = await requireActiveStoreContext(Permission.VIEW_BASIC_REPORTS);
    await confirmDashboardReviewReply({
      tenantId: session.tenantId,
      storeId: store.id,
      userId: session.userId,
      orderId,
    });
    return actionSuccess();
  } catch (error) {
    return actionError(error);
  }
}

/** A resposta fica guardada por 30 dias: abrir de novo não gasta cota. */
const REVIEW_REPLY_TTL_SECONDS = 30 * 24 * 60 * 60;

export async function generateReviewReplyAction(input: {
  orderId: string;
  /** Pede outra versão, diferente da atual. */
  previous?: string;
}): Promise<ActionResult<ReviewReplyResult>> {
  try {
    if (typeof input?.orderId !== 'string' || input.orderId.length > 64) {
      throw new ValidationError('Avaliação inválida.');
    }
    const { session, store } = await requireActiveStoreContext(Permission.VIEW_BASIC_REPORTS);
    const task = {
      tenantId: session.tenantId,
      storeId: store.id,
      userId: session.userId,
      timeZone: store.timeZone,
      entitlement: store.entitlement,
    };
    const review = await getDb().orderReview.findFirst({
      where: { orderId: input.orderId, tenantId: session.tenantId, storeId: store.id },
      select: {
        rating: true,
        comment: true,
        order: { select: { customerName: true, customerPhone: true } },
      },
    });
    if (!review) throw new ValidationError('Avaliação não encontrada.');
    const whatsapp = (text: string) => storeWhatsappUrl(review.order.customerPhone, text);
    const key = `reviews.reply:${input.orderId}`;
    const previous = typeof input.previous === 'string' ? input.previous.slice(0, 600) : '';

    if (!previous) {
      const saved = await readCachedAnswer(store.id, key);
      if (saved) {
        return actionSuccess({
          text: saved.text,
          whatsappUrl: whatsapp(saved.text),
          quota: await getAiQuotaStatus(task),
        });
      }
    }

    const prompt = buildReviewReplyPrompt({
      storeName: store.name,
      rating: review.rating,
      comment: review.comment ?? '',
      customerFirstName: firstName(review.order.customerName),
    });
    const result = await runAiTextTask(task, 'reviews.reply', {
      messages: [
        { role: 'system', content: prompt.system },
        {
          role: 'user',
          content: previous
            ? `${prompt.user}\nEscreva uma versão diferente desta: """${previous}"""`
            : prompt.user,
        },
      ],
      maxTokens: prompt.maxTokens,
      temperature: prompt.temperature,
    });
    const text = cleanReviewReply(result.text);
    if (text.length < 10) {
      throw new ValidationError('A IA não conseguiu escrever a resposta agora. Tente de novo.');
    }
    await saveCachedAnswer({
      tenantId: session.tenantId,
      storeId: store.id,
      key,
      feature: 'reviews.reply',
      text,
      ttlSeconds: REVIEW_REPLY_TTL_SECONDS,
    });
    return actionSuccess({ text, whatsappUrl: whatsapp(text), quota: result.quota });
  } catch (error) {
    return actionError(error);
  }
}
