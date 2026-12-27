import { redirect } from 'next/navigation';

import { StaleOrdersPage } from '@/components/dashboard/stale-orders-page';
import { Permission, tenantAccessScope } from '@/server/permissions';
import { getActiveStoreContext } from '@/server/services/store-context.service';

export const metadata = {
  title: 'Pedidos antigos - Painel',
};

export default async function OldOrdersPage() {
  const context = await getActiveStoreContext(Permission.VIEW_ORDERS);
  if (!context) redirect('/dashboard/stores');

  return (
    <StaleOrdersPage
      key={context.store.id}
      storeId={context.store.id}
      authorizationScope={tenantAccessScope(context.session.userId, context.session)}
      timeZone={context.store.timeZone}
    />
  );
}
