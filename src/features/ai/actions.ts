'use server';

import { z } from 'zod';

import {
  aiWritingInputSchema,
  buildWritingPrompt,
  cleanWritingOutput,
  writingInputProblem,
  type AiWritingKind,
} from '@/domain/ai/writing';
import { actionError, actionSuccess, ValidationError, type ActionResult } from '@/server/errors';
import { getDb } from '@/server/database/client';
import { Permission, type Permission as PermissionType } from '@/server/permissions';
import { runAiTextTask, type AiQuotaStatus } from '@/server/services/ai-assistant.service';
import { requireActiveStoreContext } from '@/server/services/store-context.service';

const PERMISSION_BY_KIND: Record<AiWritingKind, PermissionType> = {
  PRODUCT_DESCRIPTION: Permission.MANAGE_CATALOG,
  CATEGORY_DESCRIPTION: Permission.MANAGE_CATALOG,
  OFFER_DESCRIPTION: Permission.MANAGE_OFFERS,
  COMBO_DESCRIPTION: Permission.MANAGE_OFFERS,
  STORE_DESCRIPTION: Permission.EDIT_STORE_GENERAL,
};

/** Para o "sobre a loja": o que a loja vende, tirado do próprio cardápio. */
async function describeStoreCatalog(tenantId: string, storeId: string) {
  const categories = await getDb().category.findMany({
    where: { tenantId, storeId, archivedAt: null, isActive: true },
    orderBy: { sortOrder: 'asc' },
    take: 6,
    select: {
      name: true,
      products: {
        where: { archivedAt: null, isAvailable: true },
        orderBy: { sortOrder: 'asc' },
        take: 3,
        select: { name: true },
      },
    },
  });
  return categories
    .map((category) => {
      const products = category.products.map((product) => product.name).join(', ');
      return products ? `${category.name} (${products})` : category.name;
    })
    .join('; ')
    .slice(0, 300);
}

export async function generateWritingAction(
  rawInput: unknown,
): Promise<ActionResult<{ text: string; cached: boolean; quota: AiQuotaStatus }>> {
  try {
    const parsed = aiWritingInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError('Pedido inválido para a IA.', [
        { issues: z.treeifyError(parsed.error) },
      ]);
    }
    const input = parsed.data;
    const { session, store } = await requireActiveStoreContext(PERMISSION_BY_KIND[input.kind]);

    const problem = writingInputProblem(input);
    if (problem) throw new ValidationError(problem);

    const enriched =
      input.kind === 'STORE_DESCRIPTION' && !input.extra
        ? { ...input, extra: await describeStoreCatalog(session.tenantId, store.id) }
        : input;

    const prompt = buildWritingPrompt(enriched, store.name);
    const result = await runAiTextTask(
      {
        tenantId: session.tenantId,
        storeId: store.id,
        userId: session.userId,
        timeZone: store.timeZone,
        entitlement: store.entitlement,
      },
      `writing.${input.kind}`,
      {
        messages: [
          { role: 'system', content: prompt.system },
          { role: 'user', content: prompt.user },
        ],
        maxTokens: prompt.maxTokens,
        temperature: prompt.temperature,
      },
    );

    const text = cleanWritingOutput(result.text, prompt.maxChars);
    if (!text) throw new ValidationError('A IA não trouxe um texto útil. Tente gerar outro.');
    return actionSuccess({ text, cached: result.cached, quota: result.quota });
  } catch (error) {
    return actionError(error);
  }
}
