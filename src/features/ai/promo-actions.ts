'use server';

import { offerBenefit, scheduleLabel, couponPromoFacts } from '@/domain/ai/promotion-facts';
import { getDb } from '@/server/database/client';
import { listOffersForActiveStore } from '@/server/services/offer.service';
import { z } from 'zod';

import {
  buildPromoTextPrompt,
  finishPromoText,
  promoTextInputSchema,
  whatsappShareUrl,
} from '@/domain/ai/promo-text';
import { getStorefrontUrl } from '@/lib/storefront/urls';
import { actionError, actionSuccess, ValidationError, type ActionResult } from '@/server/errors';
import { Permission } from '@/server/permissions';
import { runAiTextTask, type AiQuotaStatus } from '@/server/services/ai-assistant.service';
import { requireActiveStoreContext } from '@/server/services/store-context.service';

export interface PromoTextResult {
  text: string;
  /** Abre o WhatsApp para o dono escolher o contato ou grupo (só no canal WhatsApp). */
  whatsappUrl: string | null;
  quota: AiQuotaStatus;
}

/**
 * Legenda de Instagram ou mensagem de WhatsApp para uma oferta ou cupom. A
 * mesma promoção e canal reaproveitam a resposta (sem gastar cota de novo);
 * "outra versão" gera um texto diferente.
 */
export async function generatePromoTextAction(
  rawInput: unknown,
): Promise<ActionResult<PromoTextResult>> {
  try {
    const request = z
      .object({
        kind: z.enum(['COUPON', 'OFFER']),
        id: z.guid(),
        channel: z.enum(['INSTAGRAM', 'WHATSAPP']),
        previous: z.string().max(1200).optional(),
      })
      .safeParse(rawInput);
    if (!request.success) throw new ValidationError('Promoção inválida.');
    const { id, kind, channel, previous } = request.data;
    const { session, store } = await requireActiveStoreContext(
      kind === 'COUPON' ? Permission.MANAGE_COUPONS : Permission.MANAGE_OFFERS,
    );
    let facts;
    if (kind === 'COUPON') {
      const row = await getDb().coupon.findFirst({
        where: { tenantId: session.tenantId, storeId: store.id, id, isActive: true },
      });
      if (
        !row ||
        (row.expiresAt && row.expiresAt <= new Date()) ||
        (row.maxUsages !== null && row.usageCount >= row.maxUsages)
      )
        throw new ValidationError('Cupom indisponível.');
      facts = couponPromoFacts(
        {
          ...row,
          startsAt: row.startsAt?.toISOString() ?? null,
          expiresAt: row.expiresAt?.toISOString() ?? null,
          createdAt: row.createdAt.toISOString(),
          updatedAt: row.updatedAt.toISOString(),
        },
        store.timeZone,
      );
    } else {
      const entry = (await listOffersForActiveStore({}, id)).offers[0];
      if (
        !entry ||
        entry.ended ||
        entry.unavailableReason ||
        !entry.offer.isActive ||
        entry.offer.archivedAt
      )
        throw new ValidationError('Oferta indisponível.');
      const o = entry.offer;
      facts = {
        kind,
        title: o.name,
        benefit: offerBenefit(entry),
        schedule: scheduleLabel({
          ...o,
          startsOn: o.startsOn?.toISOString().slice(0, 10) ?? null,
          endsOnExclusive: o.endsOnExclusive?.toISOString().slice(0, 10) ?? null,
        }),
      };
    }
    const parsed = promoTextInputSchema.safeParse({ ...facts, channel, previous });
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? 'Promoção inválida.', [
        { issues: z.treeifyError(parsed.error) },
      ]);
    }
    const input = parsed.data;

    const prompt = buildPromoTextPrompt(input, store.name);
    const result = await runAiTextTask(
      {
        tenantId: session.tenantId,
        storeId: store.id,
        userId: session.userId,
        timeZone: store.timeZone,
        entitlement: store.entitlement,
      },
      'marketing.promo-text',
      {
        messages: [
          { role: 'system', content: prompt.system },
          { role: 'user', content: prompt.user },
        ],
        maxTokens: prompt.maxTokens,
        temperature: prompt.temperature,
        timeoutMs: 30_000,
      },
    );
    const text = finishPromoText(result.text, input, getStorefrontUrl(store.slug));
    if (!text) throw new ValidationError('A IA não trouxe um texto útil. Tente outra versão.');
    return actionSuccess({
      text,
      whatsappUrl: input.channel === 'WHATSAPP' ? whatsappShareUrl(text) : null,
      quota: result.quota,
    });
  } catch (error) {
    return actionError(error);
  }
}
