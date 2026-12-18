'use server';

import { updateTag } from 'next/cache';
import { z } from 'zod';

import {
  AI_BATCH_DESCRIPTION_MAX,
  buildBatchDescriptionPrompt,
  buildMenuImportPrompt,
  menuImportInputSchema,
  parseBatchDescriptions,
  parseMenuImportOutput,
  type MenuImportRow,
} from '@/domain/ai/catalog-assist';
import { CACHE_TAGS } from '@/server/cache';
import { getDb } from '@/server/database/client';
import { actionError, actionSuccess, ValidationError, type ActionResult } from '@/server/errors';
import { Permission } from '@/server/permissions';
import * as auditRepo from '@/server/repositories/audit-log.repository';
import {
  runAiTextTask,
  type AiQuotaStatus,
  type AiTaskContext,
} from '@/server/services/ai-assistant.service';
import { requireActiveStoreContext } from '@/server/services/store-context.service';

async function catalogTaskContext(storeId: string) {
  const context = await requireActiveStoreContext(Permission.MANAGE_CATALOG, storeId);
  const task: AiTaskContext = {
    tenantId: context.session.tenantId,
    storeId: context.store.id,
    userId: context.session.userId,
    timeZone: context.store.timeZone,
    entitlement: context.store.entitlement,
  };
  return { ...context, task };
}

// =============================================================================
// Importar cardápio de texto colado
// =============================================================================

export async function extractMenuFromTextAction(
  rawInput: unknown,
  expectedStoreId: string,
): Promise<
  ActionResult<{
    rows: MenuImportRow[];
    skippedLines: number;
    cached: boolean;
    quota: AiQuotaStatus;
  }>
> {
  try {
    const parsed = menuImportInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? 'Texto inválido.');
    }
    const { task } = await catalogTaskContext(expectedStoreId);
    const prompt = buildMenuImportPrompt(parsed.data.text);
    const result = await runAiTextTask(task, 'catalog.import-text', {
      messages: [
        { role: 'system', content: prompt.system },
        { role: 'user', content: prompt.user },
      ],
      maxTokens: prompt.maxTokens,
      temperature: prompt.temperature,
      timeoutMs: prompt.timeoutMs,
    });
    const { rows, skippedLines } = parseMenuImportOutput(result.text, parsed.data.text);
    if (rows.length === 0) {
      throw new ValidationError(
        'Não encontrei produtos com preço nesse texto. Confira se os preços estão junto dos nomes.',
      );
    }
    return actionSuccess({ rows, skippedLines, cached: result.cached, quota: result.quota });
  } catch (error) {
    return actionError(error);
  }
}

// =============================================================================
// Descrições em lote para produtos sem descrição
// =============================================================================

export interface DescriptionSuggestion {
  productId: string;
  name: string;
  category: string;
  description: string;
}

export async function suggestMissingDescriptionsAction(
  expectedStoreId: string,
): Promise<
  ActionResult<{ suggestions: DescriptionSuggestion[]; remaining: number; quota: AiQuotaStatus }>
> {
  try {
    const { session, store, task } = await catalogTaskContext(expectedStoreId);
    const where = {
      tenantId: session.tenantId,
      storeId: store.id,
      archivedAt: null,
      category: { archivedAt: null },
      OR: [{ description: null }, { description: '' }],
    };
    const [products, total] = await Promise.all([
      getDb().product.findMany({
        where,
        orderBy: [{ category: { sortOrder: 'asc' } }, { sortOrder: 'asc' }],
        take: AI_BATCH_DESCRIPTION_MAX,
        select: { id: true, name: true, category: { select: { name: true } } },
      }),
      getDb().product.count({ where }),
    ]);
    if (products.length === 0) {
      throw new ValidationError('Todos os produtos já têm descrição.');
    }

    const items = products.map((product) => ({
      name: product.name,
      category: product.category.name,
    }));
    const prompt = buildBatchDescriptionPrompt(items);
    const result = await runAiTextTask(task, 'catalog.batch-descriptions', {
      messages: [
        { role: 'system', content: prompt.system },
        { role: 'user', content: prompt.user },
      ],
      maxTokens: prompt.maxTokens,
      temperature: prompt.temperature,
    });
    const descriptions = parseBatchDescriptions(result.text, products.length);
    const suggestions = products.flatMap((product, index) => {
      const description = descriptions.get(index);
      return description
        ? [
            {
              productId: product.id,
              name: product.name,
              category: product.category.name,
              description,
            },
          ]
        : [];
    });
    if (suggestions.length === 0) {
      throw new ValidationError('A IA não trouxe descrições úteis. Tente de novo.');
    }
    return actionSuccess({
      suggestions,
      remaining: Math.max(0, total - products.length),
      quota: result.quota,
    });
  } catch (error) {
    return actionError(error);
  }
}

const applyDescriptionsSchema = z
  .array(
    z.object({
      productId: z.guid(),
      description: z.string().trim().min(3).max(500),
    }),
  )
  .min(1, 'Escolha ao menos uma descrição.')
  .max(AI_BATCH_DESCRIPTION_MAX);

/**
 * Salva as descrições aprovadas. Só preenche produtos que continuam sem
 * descrição: se alguém escreveu uma no meio-tempo, ela é mantida.
 */
export async function applyProductDescriptionsAction(
  rawItems: unknown,
): Promise<ActionResult<{ updated: number }>> {
  try {
    const parsed = applyDescriptionsSchema.safeParse(rawItems);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? 'Descrições inválidas.');
    }
    const { session, store } = await requireActiveStoreContext(Permission.MANAGE_CATALOG);
    const scope = { tenantId: session.tenantId, storeId: store.id };

    const updated = await getDb().$transaction(async (tx) => {
      let count = 0;
      for (const item of parsed.data) {
        const result = await tx.product.updateMany({
          where: {
            ...scope,
            id: item.productId,
            archivedAt: null,
            OR: [{ description: null }, { description: '' }],
          },
          data: { description: item.description, version: { increment: 1 } },
        });
        count += result.count;
      }
      await auditRepo.createAuditLog(
        {
          ...scope,
          userId: session.userId,
          action: 'PRODUCT_UPDATED',
          entity: 'Catalog',
          entityId: store.id,
          metadata: { aiDescriptions: true, updated: count },
        },
        tx,
      );
      return count;
    });
    updateTag(CACHE_TAGS.catalog(store.id));
    return actionSuccess({ updated });
  } catch (error) {
    return actionError(error);
  }
}
