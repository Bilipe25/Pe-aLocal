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
  const data = await listCouponsForActiveStore({ page: query.page });
  if (data.page > data.totalPages) {
    redirect(`/dashboard/coupons?page=${data.totalPages}`);
  }
  const canEdit = hasTenantPermission(data.session.tenantRole, Permission.MANAGE_COUPONS);
  const coupons = data.coupons.map((coupon) => ({
    ...coupon,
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
        canEdit={canEdit}
        page={data.page}
        totalPages={data.totalPages}
        total={data.total}
        referenceTime={data.referenceTime}
        timeZone={data.timeZone}
        draft={canEdit ? draft : undefined}
        aiEnabled={canEdit && isAiAvailable()}
      />
    </div>
  );
}
