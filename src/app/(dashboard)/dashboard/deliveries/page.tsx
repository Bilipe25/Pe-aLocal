import { CourierDeliveries } from '@/features/deliveries/components/courier-deliveries';
import { requirePermission } from '@/server/auth';
import { Permission } from '@/server/permissions';
import { getOwnDeliveries } from '@/server/services/courier.service';

export const metadata = { title: 'Suas entregas' };

export default async function DeliveriesPage() {
  const session = await requirePermission(Permission.DELIVER_ORDERS);
  return (
    <CourierDeliveries
      tenantId={session.tenantId}
      userId={session.userId}
      initialData={await getOwnDeliveries()}
    />
  );
}
