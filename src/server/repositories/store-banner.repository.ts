import { legacyBannerFilter } from '@/server/banners/rollout';
import { getDb } from '@/server/database/client';

export function listPublicStoreBanners(tenantId: string, storeId: string, now: Date) {
  return getDb().storeBanner.findMany({
    where: {
      tenantId,
      storeId,
      ...legacyBannerFilter(),
      isActive: true,
      AND: [
        { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
        { OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
      ],
      OR: [{ assetId: null }, { asset: { status: 'ACTIVE', deletedAt: null } }],
    },
    orderBy: [{ priority: 'desc' }, { createdAt: 'asc' }],
    take: 3,
    select: {
      id: true,
      title: true,
      subtitle: true,
      buttonText: true,
      destinationType: true,
      destinationValue: true,
      priority: true,
      asset: { select: { id: true, altText: true } },
    },
  });
}
