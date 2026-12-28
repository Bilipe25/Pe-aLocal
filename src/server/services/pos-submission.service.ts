import 'server-only';

import { requireTenantStoreAccess } from '@/server/auth';
import { getDb } from '@/server/database/client';
import { Permission } from '@/server/permissions';

/**
 * Diz se um envio do PDV virou pedido, só pela chave dele. Não passa pelas
 * regras de criação: balcão, cliente ou mesa que mudaram depois não podem fazer
 * um pedido que já existe parecer recusado.
 *
 * Espera a mesma trava da criação: um envio que está sendo gravado agora
 * termina antes da resposta.
 */
export async function findPosSubmission(input: { storeId: string; key: string }) {
  const { session, store } = await requireTenantStoreAccess(input.storeId, Permission.OPERATE_POS);
  const order = await getDb().$transaction(async (tx) => {
    await tx.$executeRaw`
      SELECT pg_advisory_xact_lock(hashtextextended(${`${store.id}:${input.key}`}, 0))
    `;
    return tx.order.findFirst({
      where: {
        storeId: store.id,
        tenantId: session.tenantId,
        createdById: session.userId,
        origin: 'POS',
        idempotencyKey: input.key,
      },
      select: { id: true, orderNumber: true, publicToken: true },
    });
  });
  return { userId: session.userId, order };
}
