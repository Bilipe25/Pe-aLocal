import 'server-only';
import { unstable_cache } from 'next/cache';

import { loyaltyRewardLabel } from '@/features/storefront/benefits';
import { CACHE_TAGS } from '@/server/cache';
import { getDb } from '@/server/database/client';
import type { PublicLoyaltyPromiseDto } from '@/types/storefront';

async function getPublicLoyaltyPromiseFromDb(
  storeId: string,
  tenantId: string,
): Promise<PublicLoyaltyPromiseDto | null> {
  const db = getDb();
  const entitlement = await db.storeEntitlement.findFirst({
    where: { tenantId, storeId, loyaltyEnabled: true, consumerIdentityEnabled: true },
    select: { id: true },
  });
  if (!entitlement) return null;
  const program = await db.loyaltyProgram.findFirst({
    where: { tenantId, storeId, isActive: true },
    orderBy: { version: 'desc' },
    select: {
      requiredOrders: true,
      rewardType: true,
      rewardValue: true,
      percentageBasisPoints: true,
      freeProductNameSnapshot: true,
      minimumOrderValue: true,
      minimumEarningValue: true,
    },
  });
  if (!program || program.requiredOrders < 1) return null;
  return {
    requiredOrders: program.requiredOrders,
    rewardLabel: loyaltyRewardLabel(program),
    minimumOrderValue: program.minimumOrderValue,
    minimumEarningValue: program.minimumEarningValue,
  };
}

/**
 * Promessa pública da fidelidade (sem dados do cliente), para a faixa de
 * benefícios do cardápio. Usa a tag de ofertas: salvar a fidelidade e mudar o
 * plano da loja já expiram essa tag.
 */
export async function getPublicLoyaltyPromise(storeId: string, tenantId: string) {
  return unstable_cache(
    () => getPublicLoyaltyPromiseFromDb(storeId, tenantId),
    ['public-loyalty-promise', storeId],
    { revalidate: 300, tags: [CACHE_TAGS.offers(storeId)] },
  )();
}
