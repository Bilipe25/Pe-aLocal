import { menuBannerSchemaReady } from '@/server/banners/rollout';
import { getDb } from '@/server/database/client';
import { redirect } from 'next/navigation';

import { PageHeader } from '@/components/shared/page-header';
import { CouponsManager } from '@/features/coupons/components/coupons-manager';
import { hasTenantPermission, Permission } from '@/server/permissions';
import { isAiAvailable } from '@/server/services/ai-assistant.service';
import { listCouponsForActiveStore } from '@/server/services/coupon.service';

export const metadata = {
  title: 'Cupons',
  description: 'Promoções exclusivas da loja.',
};

export default async function CouponsPage({
  searchParams,
}: {
  searchParams: Promise<{
    page?: string;
    status?: string;
    busca?: string;
    novo?: string;
    codigo?: string;
    tipo?: string;
    valor?: string;
  }>;
}) {
  const query = await searchParams;
  // Vindo do assistente: abre o formulário já preenchido para o dono conferir.
  const draftValue = Number(query.valor);
  const draft =
    query.novo === '1' &&
    query.codigo &&
    /^[A-Z0-9_-]{3,32}$/.test(query.codigo) &&
    (query.tipo === 'PERCENTAGE' || query.tipo === 'FIXED') &&
    Number.isFinite(draftValue) &&
    draftValue > 0
      ? { code: query.codigo, type: query.tipo as 'PERCENTAGE' | 'FIXED', value: draftValue }
      : undefined;
  const data = await listCouponsForActiveStore({
    page: query.page,
    status: query.status,
    search: query.busca,
  });
  if (data.page > data.totalPages) {
    const params = new URLSearchParams({ page: String(data.totalPages) });
    if (data.status !== 'ALL') params.set('status', data.status);
    if (data.search) params.set('busca', data.search);
    redirect(`/dashboard/coupons?${params}`);
  }
  const canEdit = hasTenantPermission(data.session, Permission.MANAGE_COUPONS);
  const allowBanners = menuBannerSchemaReady() && canEdit;
  const publicIds = new Set(
    allowBanners && data.coupons.length
      ? (
          await getDb().coupon.findMany({
            where: {
              tenantId: data.session.tenantId,
              storeId: data.store.id,
              id: { in: data.coupons.map((c) => c.id) },
              isPublic: true,
            },
            select: { id: true },
          })
        ).map((c) => c.id)
      : [],
  );
  const coupons = data.coupons.map((coupon) => ({
    ...coupon,
    isPublic: publicIds.has(coupon.id),
    startsAt: coupon.startsAt?.toISOString() ?? null,
    expiresAt: coupon.expiresAt?.toISOString() ?? null,
    createdAt: coupon.createdAt.toISOString(),
    updatedAt: coupon.updatedAt.toISOString(),
  }));

  return (
    <div>
      <PageHeader
        title="Cupons"
        description="Crie descontos por loja com validade, limites e rastreabilidade."
      />
      <CouponsManager
        coupons={coupons}
        bannerStoreId={allowBanners ? data.store.id : undefined}
        openNew={query.novo === '1'}
        canEdit={canEdit}
        page={data.page}
        totalPages={data.totalPages}
        total={data.total}
        referenceTime={data.referenceTime}
        timeZone={data.timeZone}
        storeSlug={data.store.slug}
        status={data.status}
        search={data.search}
        draft={canEdit ? draft : undefined}
        aiEnabled={canEdit && isAiAvailable()}
      />
    </div>
  );
}
