import { redirect } from 'next/navigation';
import { dehydrate, HydrationBoundary, QueryClient } from '@tanstack/react-query';

import { DiningRoomWorkspace } from '@/features/dining-room/dining-room-workspace';
import { diningRoomQueryKeys } from '@/lib/query/keys/dining-room';
import { Permission, tenantAccessScope } from '@/server/permissions';
import { getDiningRoomSnapshotForStore } from '@/server/services/dining-table-session.service';
import { getActiveStoreContext } from '@/server/services/store-context.service';

export const metadata = { title: 'Salão' };

export default async function DiningRoomPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { filtro, mesa } = await searchParams;
  const context = await getActiveStoreContext(Permission.VIEW_DINING_ROOM);
  if (!context) redirect('/dashboard/stores');
  const initialSnapshot = await getDiningRoomSnapshotForStore({
    tenantId: context.session.tenantId,
    storeId: context.store.id,
    storeName: context.store.name,
    enabledForNewOrders: context.store.entitlement?.dineInQrEnabled === true,
  });
  const authorizationScope = tenantAccessScope(context.session.userId, context.session);
  const queryClient = new QueryClient();
  queryClient.setQueryData(
    diningRoomQueryKeys.snapshot(context.store.id, authorizationScope),
    initialSnapshot,
  );
  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <DiningRoomWorkspace
        storeId={context.store.id}
        authorizationScope={authorizationScope}
        initialSnapshot={initialSnapshot}
        initialFilter={filtro === 'contas' ? 'BILL' : 'ALL'}
        initialTableId={typeof mesa === 'string' ? mesa : undefined}
      />
    </HydrationBoundary>
  );
}
