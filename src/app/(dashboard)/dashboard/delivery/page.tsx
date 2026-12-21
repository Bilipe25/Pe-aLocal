import { PageHeader } from '@/components/shared/page-header';
import { DeliveryFeeModeForm } from '@/features/delivery/components/delivery-fee-mode-form';
import { DeliveryZonesManager } from '@/features/delivery/components/delivery-zones-manager';
import { getDb } from '@/server/database/client';
import { hasTenantPermission, Permission } from '@/server/permissions';
import * as deliveryZoneRepo from '@/server/repositories/delivery-zone.repository';
import { requireActiveStoreContext } from '@/server/services/store-context.service';

export const metadata = { title: 'Entrega' };

export default async function DeliveryPage() {
  const { session, store } = await requireActiveStoreContext(Permission.CONFIGURE_DELIVERY_ZONES);
  const [zones, feeSettings] = await Promise.all([
    deliveryZoneRepo.listDeliveryZones(session.tenantId, store.id),
    getDb().store.findUnique({
      where: { id: store.id },
      select: {
        address: {
          select: { street: true, number: true, zipCode: true, latitude: true, longitude: true },
        },
        settings: {
          select: {
            deliveryFeeMode: true,
            deliveryFixedFee: true,
            deliveryBaseFee: true,
            deliveryFeePerKm: true,
            deliveryMaxDistanceMeters: true,
          },
        },
      },
    }),
  ]);
  const address = feeSettings?.address ?? null;
  const canEdit = hasTenantPermission(session.tenantRole, Permission.MANAGE_DELIVERY);

  return (
    <div>
      <PageHeader
        title="Áreas e taxas de entrega"
        backHref={`/dashboard/stores/${store.id}`}
        description="Defina onde entregar, quanto cobrar e o prazo para cada região."
      />
      {feeSettings?.settings && (
        <DeliveryFeeModeForm
          canEdit={canEdit}
          settings={{
            ...feeSettings.settings,
            latitude: address?.latitude ?? null,
            longitude: address?.longitude ?? null,
            storeAddressLabel: address
              ? `${address.street}, ${address.number} · CEP ${address.zipCode.replace(/^(\d{5})(\d{3})$/, '$1-$2')}`
              : null,
          }}
        />
      )}
      {feeSettings?.settings && feeSettings.settings.deliveryFeeMode !== 'ZONES' && (
        <p
          role="note"
          className="border-border bg-surface-secondary text-text-secondary mb-4 rounded-xl border p-3 text-sm"
        >
          As regiões abaixo estão guardadas, mas não entram na conta enquanto a cobrança for{' '}
          {feeSettings.settings.deliveryFeeMode === 'FIXED' ? 'taxa fixa' : 'por distância'}.
        </p>
      )}
      <DeliveryZonesManager
        zones={zones.map((zone) => ({
          id: zone.id,
          name: zone.name,
          fee: zone.fee,
          minOrderValue: zone.minOrderValue,
          estimatedTime: zone.estimatedTime,
          isActive: zone.isActive,
          sortOrder: zone.sortOrder,
          updatedAt: zone.updatedAt.toISOString(),
          postalRanges: zone.postalRanges.map((range) => ({
            id: range.id,
            postalCodeStart: range.postalCodeStart,
            postalCodeEnd: range.postalCodeEnd,
          })),
        }))}
        canEdit={canEdit}
        deliveryEnabled={Boolean(store.settings?.deliveryEnabled)}
        operationSettingsHref={`/dashboard/stores/${store.id}/operations`}
      />
    </div>
  );
}
