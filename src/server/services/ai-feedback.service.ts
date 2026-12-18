import 'server-only';

import { aiFeedbackInputSchema } from '@/domain/ai/feedback';
import { sha256 } from './ai-assistant.service';
import { getDb } from '@/server/database/client';
import { ValidationError } from '@/server/errors';

/**
 * Guarda o voto (um por pessoa e resposta; votar de novo troca). Com 👎, a
 * resposta sai do cache: a mesma pergunta gera uma resposta nova.
 */
export async function saveAiFeedback(
  scope: { tenantId: string; storeId: string; userId: string },
  raw: unknown,
) {
  const parsed = aiFeedbackInputSchema.safeParse(raw);
  if (!parsed.success) {
    throw new ValidationError(parsed.error.issues[0]?.message ?? 'Avaliação inválida.');
  }
  const input = parsed.data;
  const feature = input.answerKey.slice(0, input.answerKey.indexOf(':'));
  const data = {
    rating: input.rating,
    reason: input.rating === 'DOWN' ? (input.reason ?? null) : null,
    question: input.question.replace(
      /[\w.+-]+@[\w.-]+|(?:\+?\d[\s().-]*){8,}/g,
      '[contato removido]',
    ),
    answer: input.answer.replace(/[\w.+-]+@[\w.-]+|(?:\+?\d[\s().-]*){8,}/g, '[contato removido]'),
  };

  const key =
    'feedback:' +
    (await sha256(JSON.stringify([scope.userId, input.answerKey, input.question, input.answer])));
  await getDb().$transaction(async (tx) => {
    const receipt = await tx.aiCachedAnswer.findFirst({
      where: {
        storeId: scope.storeId,
        tenantId: scope.tenantId,
        key,
        expiresAt: { gt: new Date() },
      },
      select: { id: true },
    });
    if (!receipt) throw new ValidationError('Resposta expirada ou inválida.');

    const existing = await tx.aiFeedback.findFirst({
      where: { storeId: scope.storeId, userId: scope.userId, answerKey: input.answerKey },
      select: { id: true },
    });
    if (existing) {
      await tx.aiFeedback.update({ where: { id: existing.id }, data });
    } else {
      await tx.aiFeedback.create({
        data: {
          ...data,
          tenantId: scope.tenantId,
          storeId: scope.storeId,
          userId: scope.userId,
          feature,
          answerKey: input.answerKey,
        },
      });
    }
    if (input.rating === 'DOWN') {
      await tx.aiCachedAnswer.deleteMany({
        where: { storeId: scope.storeId, tenantId: scope.tenantId, key: input.answerKey },
      });
    }
  });
}
