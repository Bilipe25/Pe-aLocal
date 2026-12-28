import 'server-only';

import type { Prisma } from '@prisma/client';

import { getDb } from '@/server/database/client';

type LoyaltyClient = Prisma.TransactionClient | ReturnType<typeof getDb>;
type StoreScope = { tenantId: string; storeId: string };

/** Programa ligado que conta os pedidos do QR da mesa; nulo quando a loja não usa a opção. */
async function getDineInEarningProgram(client: LoyaltyClient, scope: StoreScope) {
  const program = await client.loyaltyProgram.findFirst({
    where: { ...scope, isActive: true },
    orderBy: { version: 'desc' },
    select: { dineInEarningEnabled: true, minimumEarningValue: true },
  });
  return program?.dineInEarningEnabled ? program : null;
}

/** Regra da mesa para quem está na conta: vale o mínimo da cartela aberta, como na contagem. */
export async function getDineInEarningRule(input: StoreScope & { consumerIdentityId: string }) {
  const db = getDb();
  const scope = { tenantId: input.tenantId, storeId: input.storeId };
  const program = await getDineInEarningProgram(db, scope);
  if (!program) return null;
  const cycle = await db.loyaltyCycle.findFirst({
    where: { ...scope, consumerIdentityId: input.consumerIdentityId, status: 'ACTIVE' },
    orderBy: { startedAt: 'asc' },
    select: { minimumEarningValue: true },
  });
  return { minimumEarningValue: (cycle ?? program).minimumEarningValue };
}

/**
 * Ficha do cliente que está na conta ao pedir pela mesa. Sem a opção ligada, sem conta
 * ou sem ficha na loja, o pedido segue sem cliente, como sempre foi.
 */
export async function findDineInLoyaltyCustomerId(
  tx: Prisma.TransactionClient,
  input: StoreScope & { sessionTokenHash: string; now: Date },
) {
  const scope = { tenantId: input.tenantId, storeId: input.storeId };
  if (!(await getDineInEarningProgram(tx, scope))) return null;
  const session = await tx.consumerSession.findFirst({
    where: {
      tokenHash: input.sessionTokenHash,
      revokedAt: null,
      expiresAt: { gt: input.now },
      consumerIdentity: {
        OR: [{ phoneVerifiedAt: { not: null } }, { emailVerifiedAt: { not: null } }],
      },
    },
    select: {
      consumerIdentity: {
        select: {
          customers: { where: { tenantId: input.tenantId }, take: 1, select: { id: true } },
        },
      },
    },
  });
  return session?.consumerIdentity.customers[0]?.id ?? null;
}
