import 'server-only';

import {
  isDuplicateMemory,
  STORE_MEMORY_MAX,
  storeMemoryTextSchema,
} from '@/domain/ai/store-memory';
import { getDb } from '@/server/database/client';
import { BusinessRuleError, NotFoundError, ValidationError } from '@/server/errors';

export interface StoreMemoryItem {
  id: string;
  text: string;
  createdAt: Date;
}

/** Anotações da loja, mais antigas primeiro (ordem estável no prompt). */
export async function listStoreMemories(
  tenantId: string,
  storeId: string,
): Promise<StoreMemoryItem[]> {
  try {
    return await getDb().aiStoreMemory.findMany({
      where: { tenantId, storeId },
      select: { id: true, text: true, createdAt: true },
      orderBy: { createdAt: 'asc' },
      take: STORE_MEMORY_MAX,
    });
  } catch (error) {
    // Sem a tabela (migração pendente) o chat segue sem memória.
    console.error('[AI_MEMORY_READ_ERROR]', error instanceof Error ? error.message : error);
    return [];
  }
}

export async function addStoreMemory(
  scope: { tenantId: string; storeId: string; userId: string },
  rawText: unknown,
) {
  const parsed = storeMemoryTextSchema.safeParse(rawText);
  if (!parsed.success) {
    throw new ValidationError(parsed.error.issues[0]?.message ?? 'Anotação inválida.');
  }
  return getDb().$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${scope.storeId}),71023)`;
    const existing = await tx.aiStoreMemory.findMany({
      where: { tenantId: scope.tenantId, storeId: scope.storeId },
      select: { text: true },
      take: STORE_MEMORY_MAX,
    });
    if (
      isDuplicateMemory(
        parsed.data,
        existing.map((item) => item.text),
      )
    ) {
      throw new BusinessRuleError('Essa anotação já está na memória.');
    }
    if (existing.length >= STORE_MEMORY_MAX) {
      throw new BusinessRuleError(
        `A memória guarda até ${STORE_MEMORY_MAX} anotações. Apague uma para incluir outra.`,
      );
    }
    return tx.aiStoreMemory.create({
      data: {
        tenantId: scope.tenantId,
        storeId: scope.storeId,
        text: parsed.data,
        createdById: scope.userId,
      },
      select: { id: true, text: true, createdAt: true },
    });
  });
}

export async function removeStoreMemory(scope: { tenantId: string; storeId: string }, id: string) {
  const result = await getDb().aiStoreMemory.deleteMany({
    where: { id, tenantId: scope.tenantId, storeId: scope.storeId },
  });
  if (result.count === 0) throw new NotFoundError('Anotação');
}
