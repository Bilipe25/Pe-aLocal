'use server';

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
    const parsed = promoTextInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? 'Promoção inválida.', [
        { issues: z.treeifyError(parsed.error) },
      ]);
    }
    const input = parsed.data;
    const { session, store } = await requireActiveStoreContext(
      input.kind === 'COUPON' ? Permission.MANAGE_COUPONS : Permission.MANAGE_OFFERS,
    );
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
