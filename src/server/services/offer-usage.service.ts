import 'server-only';
import { Prisma } from '@prisma/client';
import { CheckoutError } from '@/server/errors';
import type { CheckoutOfferNoticeDto } from '@/types/storefront';

type UsageClient = Pick<Prisma.TransactionClient, 'storeOfferUsage'>;
export interface LimitedOffer {
  id: string;
  name?: string;
  maxTotalUses?: number | null;
  maxUsesPerCustomer?: number | null;
}
type Scope = { tenantId: string; storeId: string };

/** Private read, not a reservation. Expired timestamps alone never release an in-flight payment. */
export async function getOfferUsageEligibility(
  client: UsageClient,
  scope: Scope,
  offers: readonly LimitedOffer[],
  verifiedIdentityId: string | null,
) {
  const limited = offers.filter(
    (offer) => offer.maxTotalUses != null || offer.maxUsesPerCustomer != null,
  );
  const result = new Map<string, CheckoutOfferNoticeDto>();
  if (!limited.length) return result;
  const where = {
    ...scope,
    offerId: { in: limited.map((offer) => offer.id) },
    status: { in: ['RESERVED', 'CONSUMED'] as const },
  };
  const personalIds = limited
    .filter((offer) => offer.maxUsesPerCustomer != null)
    .map((offer) => offer.id);
  const [totals, identities] = await Promise.all([
    client.storeOfferUsage.groupBy({
      by: ['offerId'],
      where: { ...where, status: { in: ['RESERVED', 'CONSUMED'] } },
      _count: { _all: true },
    }),
    personalIds.length
      ? client.storeOfferUsage.groupBy({
          by: ['offerId', 'consumerIdentityId'],
          where: {
            ...where,
            offerId: { in: personalIds },
            status: { in: ['RESERVED', 'CONSUMED'] },
            OR: [
              { consumerIdentityId: null },
              ...(verifiedIdentityId ? [{ consumerIdentityId: verifiedIdentityId }] : []),
            ],
          },
          _count: { _all: true },
        })
      : [],
  ]);
  for (const offer of limited) {
    const total = totals.find((usage) => usage.offerId === offer.id)?._count._all ?? 0;
    const unknown =
      identities.find((usage) => usage.offerId === offer.id && usage.consumerIdentityId == null)
        ?._count._all ?? 0;
    const personal = verifiedIdentityId
      ? (identities.find(
          (usage) => usage.offerId === offer.id && usage.consumerIdentityId === verifiedIdentityId,
        )?._count._all ?? 0)
      : 0;
    const code =
      offer.maxTotalUses != null && total >= offer.maxTotalUses
        ? 'LIMIT_REACHED'
        : offer.maxUsesPerCustomer != null && unknown > 0
          ? 'HISTORY_REVIEW_REQUIRED'
          : offer.maxUsesPerCustomer != null && !verifiedIdentityId
            ? 'IDENTITY_REQUIRED'
            : offer.maxUsesPerCustomer != null && personal >= offer.maxUsesPerCustomer
              ? 'LIMIT_REACHED'
              : null;
    if (code)
      result.set(offer.id, {
        offerId: offer.id,
        name: offer.name ?? 'Oferta',
        code,
        message:
          code === 'IDENTITY_REQUIRED'
            ? 'Confirme seu acesso para usar esta oferta limitada por pessoa.'
            : code === 'HISTORY_REVIEW_REQUIRED'
              ? 'Esta oferta está indisponível enquanto a loja revisa os usos anteriores.'
              : 'Esta oferta atingiu o limite de usos disponível para este pedido.',
      });
  }
  return result;
}

/** Called in the same serializable transaction that creates the order and its unique usage rows. */
export async function assertOfferUsageAvailable(
  tx: Prisma.TransactionClient,
  scope: Scope,
  offers: readonly LimitedOffer[],
  verifiedIdentityId: string | null,
) {
  if (!offers.length) return;
  await tx.$queryRaw`SELECT "id" FROM "store_offers"
    WHERE "tenantId" = ${scope.tenantId} AND "storeId" = ${scope.storeId}
      AND "id" IN (${Prisma.join(offers.map((offer) => offer.id).sort())}) ORDER BY "id" FOR UPDATE`;
  const denied = await getOfferUsageEligibility(tx, scope, offers, verifiedIdentityId);
  const first = denied.values().next().value;
  if (first) throw new CheckoutError('CART_INVALID', first.message, 409);
}
