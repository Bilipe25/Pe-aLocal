import type { Prisma } from '@prisma/client';

import { getDb } from '@/server/database/client';

let tableReady: Promise<boolean> | null = null;

/**
 * A tabela `customer_profiles` chega por migração. Até ela existir, o checkout
 * não pode consultá-la dentro da transação do pedido (um erro ali derruba o
 * pedido), então a existência é conferida uma vez, fora da transação.
 */
export function isCustomerBlockCheckReady() {
  tableReady ??= (async () => {
    try {
      const rows = await getDb().$queryRaw<
        Array<{ ready: boolean }>
      >`SELECT to_regclass('public.customer_profiles') IS NOT NULL AS ready`;
      return Boolean(rows[0]?.ready);
    } catch {
      return false;
    }
  })().then((ready) => {
    if (!ready) tableReady = null; // tenta de novo no próximo pedido
    return ready;
  });
  return tableReady;
}

/** Telefone bloqueado pelo lojista (golpe/trote) não faz pedido online. */
export async function isCustomerPhoneBlocked(
  tx: Prisma.TransactionClient,
  tenantId: string,
  phoneNormalized: string,
) {
  const row = await tx.customerProfile.findFirst({
    where: { tenantId, blockedAt: { not: null }, customer: { tenantId, phoneNormalized } },
    select: { id: true },
  });
  return Boolean(row);
}

export const BLOCKED_CUSTOMER_MESSAGE =
  'Não foi possível concluir este pedido pelo cardápio. Fale com a loja.';

/** Anotação e marcadores da equipe, para mostrar no pedido e no PDV. */
export async function getStaffCustomerProfiles(tenantId: string, customerIds: string[]) {
  const ids = [...new Set(customerIds.filter(Boolean))];
  const empty = new Map<string, { note: string | null; tags: string[]; blocked: boolean }>();
  if (!ids.length || !(await isCustomerBlockCheckReady())) return empty;
  const rows = await getDb().customerProfile.findMany({
    where: { tenantId, customerId: { in: ids } },
    select: { customerId: true, note: true, tags: true, blockedAt: true },
  });
  for (const row of rows) {
    empty.set(row.customerId, { note: row.note, tags: row.tags, blocked: Boolean(row.blockedAt) });
  }
  return empty;
}
