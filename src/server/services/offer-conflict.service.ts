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

export interface OfferConflictCandidate extends OfferSchedule {
  id: string;
  name: string;
  kind: StoreOfferKind;
  productId: string | null;
  modalities: readonly string[];
  /** Promoção antiga sem oferta nova: não tem tela de edição. */
  legacy?: boolean;
}

type ConflictOffer = { id: string; name: string; legacy: boolean };

export interface OfferConflict {
  /** O que as duas ofertas disputam: um produto, o carrinho ou a entrega. */
  scope: 'PRODUCT' | 'CART' | 'DELIVERY';
  offers: [ConflictOffer, ConflictOffer];
}

function conflictScope(offer: OfferConflictCandidate): string | null {
  if (offer.productId) return `PRODUCT:${offer.productId}`;
  if (offer.kind === 'CART_FIXED_DISCOUNT') return 'CART';
  if (offer.kind === 'FREE_DELIVERY') return 'DELIVERY';
  return null;
}

function schedulesMayOverlap(left: OfferSchedule, right: OfferSchedule) {
  try {
    return offerSchedulesOverlap(left, right);
  } catch {
    // Agenda inválida gravada: melhor avisar do que esconder.
    return true;
  }
}

/**
 * Pares de ofertas ativas que podem valer ao mesmo tempo no mesmo escopo. No pedido,
 * nenhuma delas é aplicada (a venda segue pelo preço normal), então o lojista precisa
 * saber para pausar ou ajustar a agenda de uma delas.
 */
export function findOfferConflicts(offers: readonly OfferConflictCandidate[]): OfferConflict[] {
  const conflicts: OfferConflict[] = [];
  const sorted = [...offers].sort((left, right) => left.id.localeCompare(right.id));
  for (let i = 0; i < sorted.length; i += 1) {
    const left = sorted[i];
    const leftScope = conflictScope(left);
    if (!leftScope) continue;
    for (let j = i + 1; j < sorted.length; j += 1) {
      const right = sorted[j];
      if (conflictScope(right) !== leftScope) continue;
      if (!offerModalitiesOverlap(left.modalities, right.modalities)) continue;
      if (!schedulesMayOverlap(left, right)) continue;
      conflicts.push({
        scope: leftScope.startsWith('PRODUCT') ? 'PRODUCT' : (leftScope as 'CART' | 'DELIVERY'),
        offers: [
          { id: left.id, name: left.name, legacy: Boolean(left.legacy) },
          { id: right.id, name: right.name, legacy: Boolean(right.legacy) },
        ],
      });
    }
  }
  return conflicts;
}
