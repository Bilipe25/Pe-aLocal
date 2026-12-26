import { getDb } from '@/server/database/client';
import { courierStores, courierView } from '@/server/services/courier-view';
import { CourierApp } from '@/features/deliveries/components/courier-app';
import { CourierDeliveries } from '@/features/deliveries/components/courier-deliveries';
import { requirePermission } from '@/server/auth';
import { Permission } from '@/server/permissions';
import { getOwnDeliveries } from '@/server/services/courier.service';

export const metadata = { title: 'Suas entregas' };

export default async function DeliveriesPage({
  searchParams,
}: {
  searchParams: Promise<{ store?: string }>;
}) {
  const session = await requirePermission(Permission.DELIVER_ORDERS);
  const { tenantId, userId, name } = session;
  const stores = await courierStores(getDb(), tenantId, userId);
  const requested = (await searchParams).store;
  const selected = stores.find((s) => s.id === requested) ?? stores[0];
  if (selected) {
    const initial = await courierView(getDb(), { tenantId, userId, storeId: selected.id });
    return (
      <CourierApp
        key={selected.id}
        initial={initial}
        stores={stores}
        userId={userId}
        tenantId={tenantId}
        name={name}
      />
    );
  }
  return (
    <CourierDeliveries
      tenantId={session.tenantId}
      userId={session.userId}
      initialData={await getOwnDeliveries()}
    />
  );
}
