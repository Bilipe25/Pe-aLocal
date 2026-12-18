import 'server-only';

import { getDb } from '@/server/database/client';

// Respostas da IA guardadas por loja: a mesma pergunta não paga duas vezes e o
// resumo do dia aparece sozinho quando o lojista volta ao painel. Falha aqui
// nunca derruba o assistente: sem cache, ele só chama a IA de novo.

export interface CachedAnswer {
  text: string;
  createdAt: Date;
}

export async function readCachedAnswer(
  storeId: string,
  key: string,
  now: Date = new Date(),
): Promise<CachedAnswer | null> {
  try {
    const row = await getDb().aiCachedAnswer.findUnique({
      where: { storeId_key: { storeId, key } },
      select: { text: true, createdAt: true, expiresAt: true },
    });
    if (!row || row.expiresAt <= now) return null;
    return { text: row.text, createdAt: row.createdAt };
  } catch (error) {
    console.error('[AI_CACHE_READ_ERROR]', error instanceof Error ? error.message : error);
    return null;
  }
}

export async function saveCachedAnswer(input: {
  tenantId: string;
  storeId: string;
  key: string;
  feature: string;
  text: string;
  ttlSeconds: number;
  now?: Date;
}): Promise<void> {
  const now = input.now ?? new Date();
  const expiresAt = new Date(now.getTime() + input.ttlSeconds * 1000);
  const text = input.text.slice(0, 8000);
  try {
    await getDb().aiCachedAnswer.upsert({
      where: { storeId_key: { storeId: input.storeId, key: input.key } },
      create: {
        tenantId: input.tenantId,
        storeId: input.storeId,
        key: input.key,
        feature: input.feature,
        text,
        createdAt: now,
        expiresAt,
      },
      update: { text, feature: input.feature, createdAt: now, expiresAt },
    });
    // Limpeza oportunista: as vencidas desta loja saem junto.
    await getDb().aiCachedAnswer.deleteMany({
      where: { storeId: input.storeId, expiresAt: { lt: now } },
    });
  } catch (error) {
    console.error('[AI_CACHE_WRITE_ERROR]', error instanceof Error ? error.message : error);
  }
}
