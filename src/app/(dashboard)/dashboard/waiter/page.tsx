import type { Metadata } from 'next';

import { KitchenStorePicker } from '@/components/kds/kitchen-store-picker';
import { EmptyState } from '@/components/shared/empty-state';
import { WaiterApp } from '@/features/waiter/components/waiter-app';
import { requirePermission } from '@/server/auth';
import { Permission } from '@/server/permissions';
import {
  getActiveStoreContext,
  listAccessibleStores,
} from '@/server/services/store-context.service';
import { getWaiterSnapshot, requireWaiter } from '@/server/services/waiter.service';

export const metadata: Metadata = { title: 'Mesas - PedidoLocal' };

export default async function WaiterPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requirePermission(Permission.SERVE_TABLES);
  const [{ items: stores }, context, { loja }] = await Promise.all([
    listAccessibleStores({ pageSize: 100 }, Permission.SERVE_TABLES),
    getActiveStoreContext(Permission.SERVE_TABLES),
    searchParams,
  ]);
  if (stores.length > 1 && (!context || loja === 'escolher')) {
    return (
      <KitchenStorePicker
        stores={stores}
        title="Em qual loja você está?"
        returnTo="/dashboard/waiter"
      />
    );
  }
  if (!context) {
    return (
      <main className="mx-auto max-w-lg px-4 py-8">
        <EmptyState
          title="Nenhuma loja para atender"
          description="A loja está desativada ou você ainda não tem acesso. Avise o proprietário."
        />
      </main>
    );
  }
  const { store } = context;
  if (!store.entitlement?.posEnabled || !store.entitlement.dineInQrEnabled) {
    return (
      <main className="mx-auto max-w-lg px-4 py-8">
        <EmptyState
          title="Atendimento nas mesas indisponível"
          description={`O plano da ${store.name} não inclui PDV e mesas. Avise o proprietário.`}
          {...(stores.length > 1
            ? { actionLabel: 'Escolher outra loja', actionHref: '/dashboard/waiter?loja=escolher' }
            : {})}
        />
      </main>
    );
  }
  const snapshot = await getWaiterSnapshot(await requireWaiter(store.id));
  return (
    <WaiterApp
      key={store.id}
      storeId={store.id}
      userId={session.userId}
      userName={session.name}
      initialSnapshot={snapshot}
      canSwitchStore={stores.length > 1}
    />
  );
}
