import { IncidentAlerts } from '@/features/deliveries/components/courier-office';
import { redirect } from 'next/navigation';
import { dehydrate, HydrationBoundary, QueryClient } from '@tanstack/react-query';

import { OrdersPanel } from '@/components/dashboard/orders-panel';
import { ReceiptMethodsProvider } from '@/components/dashboard/receive-dialog';
import { receiptMethodsByModality } from '@/domain/orders/receipt-methods';
import { ORDER_ACTIVE_STATUSES } from '@/features/orders/query-constants';
import { businessDate } from '@/features/stores/next-business-day';
import { orderQueryKeys } from '@/lib/query/keys/orders';
import { Permission, tenantAccessScope } from '@/server/permissions';
import { getStoreSchedule } from '@/server/services/store-sales.service';
import { getOrderBoardBootstrap } from '@/server/services/order-query.service';
import { getActiveStoreContext } from '@/server/services/store-context.service';

export const metadata = {
  title: 'Pedidos - Painel',
};

export default async function OrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ stale?: string }>;
}) {
  // Endereço antigo da lista, ainda em avisos já enviados aos aparelhos.
  if ((await searchParams).stale === '1') redirect('/dashboard/orders/antigos');
  const context = await getActiveStoreContext(Permission.VIEW_ORDERS);
  if (!context) redirect('/dashboard/stores');
  const schedule = await getStoreSchedule({
    tenantId: context.session.tenantId,
    storeId: context.store.id,
  });
  const initialLocalDate = businessDate(schedule, new Date());
  const queryContext = {
    tenantId: context.session.tenantId,
    storeId: context.store.id,
    timeZone: context.store.timeZone,
    userId: context.session.userId,
    tenantRole: context.session.tenantRole,
    permissionOverrides: context.session.permissionOverrides,
    estimatedTimeMaxMinutes: context.store.settings?.estimatedTimeMaxMinutes ?? 50,
    operationalSlaEnabled: context.store.entitlement?.operationalSlaEnabled ?? false,
    operationalSlaEnabledAt: context.store.entitlement?.operationalSlaEnabledAt ?? null,
  };
  const { notificationBaseline, initialBoard } = await getOrderBoardBootstrap(queryContext, {
    localDate: initialLocalDate,
    statuses: ORDER_ACTIVE_STATUSES,
  });
  const authorizationScope = tenantAccessScope(context.session.userId, context.session);
  const initialFilters = {
    localDate: initialLocalDate,
    statuses: [...ORDER_ACTIVE_STATUSES],
  };
  const queryClient = new QueryClient();
  queryClient.setQueryData(
    orderQueryKeys.board(context.store.id, authorizationScope, initialFilters),
    initialBoard,
  );

  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <IncidentAlerts storeId={context.store.id} />
      <ReceiptMethodsProvider value={receiptMethodsByModality(context.store.settings)}>
        <OrdersPanel
          storeId={context.store.id}
          storeName={context.store.name}
          schedule={schedule}
          initialLocalDate={initialLocalDate}
          authorizationScope={authorizationScope}
          notificationBaseline={notificationBaseline}
          initialBoard={initialBoard}
        />
      </ReceiptMethodsProvider>
    </HydrationBoundary>
  );
}
