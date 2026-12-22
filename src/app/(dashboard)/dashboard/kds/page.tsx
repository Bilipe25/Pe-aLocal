import type { Metadata, Viewport } from 'next';
import { redirect } from 'next/navigation';

import { dehydrate, HydrationBoundary, QueryClient } from '@tanstack/react-query';

import { FeatureNotIncluded } from '@/components/dashboard/feature-not-included';
import { KdsBoard } from '@/components/kds/kds-board';
import { PANEL_APPS, panelAppMetadata } from '@/lib/pwa/manifest';
import { kdsQueryKeys } from '@/lib/query/keys/kds';
import { hasTenantPermission, Permission } from '@/server/permissions';
import { getKdsSnapshot } from '@/server/services/kds-query.service';
import { getActiveStoreContext } from '@/server/services/store-context.service';

export const metadata: Metadata = {
  title: 'Tela da cozinha - PedidoLocal',
  // A cozinha é instalada como app próprio, separado do painel.
  ...panelAppMetadata('cozinha'),
};

export const viewport: Viewport = {
  themeColor: PANEL_APPS.cozinha.themeColor,
};

export default async function KdsPage() {
  const context = await getActiveStoreContext(Permission.VIEW_ORDERS);
  if (!context) redirect('/dashboard/stores');
  // Dentro do escopo do app Cozinha: sem o recurso, explica em vez de sair do app.
  if (!context.store.entitlement?.kdsEnabled) return <FeatureNotIncluded feature="kds" />;
  if (!hasTenantPermission(context.session.tenantRole, Permission.UPDATE_ORDER_STATUS)) {
    redirect('/dashboard');
  }

  const initialSnapshot = await getKdsSnapshot({
    tenantId: context.session.tenantId,
    storeId: context.store.id,
    estimatedTimeMaxMinutes: context.store.settings?.estimatedTimeMaxMinutes ?? 50,
  });
  const authorizationScope = `${context.session.userId}:${context.session.tenantRole}`;
  const queryClient = new QueryClient();
  queryClient.setQueryData(
    kdsQueryKeys.snapshot(context.store.id, authorizationScope),
    initialSnapshot,
  );

  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <KdsBoard
        storeId={context.store.id}
        storeName={context.store.name}
        timeZone={context.store.timeZone}
        authorizationScope={authorizationScope}
        initialSnapshot={initialSnapshot}
      />
    </HydrationBoundary>
  );
}
