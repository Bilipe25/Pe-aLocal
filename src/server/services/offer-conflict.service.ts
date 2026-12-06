import type { Prisma, StoreOfferKind } from '@prisma/client';
import { offerSchedulesOverlap, type OfferSchedule } from '@/domain/offers/schedule';
import { ConflictError } from '@/server/errors';

interface OfferConflictScope extends OfferSchedule {
  kind: StoreOfferKind;
  productId?: string | null;
  modalities: readonly string[];
}

export function offerModalitiesOverlap(left: readonly string[], right: readonly string[]) {
  return (
    left.length === 0 || right.length === 0 || left.some((modality) => right.includes(modality))
  );
}

/** All automatic-offer writers share a transaction lock, including legacy promotion routes. */
export async function assertOfferWindowAvailable(
  tx: Prisma.TransactionClient,
  tenantId: string,
  storeId: string,
  scope: OfferConflictScope,
  excludeId?: string,
) {
  if (scope.kind === 'COMBO_FIXED' || scope.kind === 'COMBO_FLEXIBLE') return;
  const lockKey = scope.productId ? `${storeId}:${scope.productId}` : `${storeId}:${scope.kind}`;
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`;
  const candidates = await tx.storeOffer.findMany({
    where: {
      tenantId,
      storeId,
      ...(scope.productId
        ? {
            OR: [
              { productPrice: { productId: scope.productId } },
              { quantityPrice: { productId: scope.productId } },
              { bogo: { productId: scope.productId } },
            ],
          }
        : { kind: scope.kind }),
    },
    select: {
      id: true,
      name: true,
      isActive: true,
      archivedAt: true,
      modalities: true,
      startsOn: true,
      endsOnExclusive: true,
      weekdays: true,
      startMinute: true,
      endMinuteExclusive: true,
    },
  });
  const canonicalIds = new Set(candidates.map((candidate) => candidate.id));
  if (
    candidates.some(
      (candidate) =>
        candidate.id !== excludeId &&
        candidate.isActive &&
        !candidate.archivedAt &&
        offerModalitiesOverlap(scope.modalities, candidate.modalities) &&
        offerSchedulesOverlap(scope, candidate),
    )
  ) {
    throw new ConflictError(
      'A agenda e a modalidade se sobrepõem a outra oferta automática deste escopo.',
    );
  }
  if (!scope.productId) return;
  const legacy = await tx.storeProductPromotion.findMany({
    where: { tenantId, storeId, productId: scope.productId, isActive: true, archivedAt: null },
    select: {
      id: true,
      startsOn: true,
      endsOnExclusive: true,
      weekdays: true,
      startMinute: true,
      endMinuteExclusive: true,
    },
  });
  if (
    legacy.some(
      (candidate) =>
        candidate.id !== excludeId &&
        !canonicalIds.has(candidate.id) &&
        offerSchedulesOverlap(scope, candidate),
    )
  ) {
    throw new ConflictError('A agenda se sobrepõe a outra promoção ativa deste produto.');
  }
}
