import type { Metadata, Viewport } from 'next';
import { redirect } from 'next/navigation';

import { dehydrate, HydrationBoundary, QueryClient } from '@tanstack/react-query';

import { FeatureNotIncluded } from '@/components/dashboard/feature-not-included';
import { KdsBoard } from '@/components/kds/kds-board';
import { KitchenStorePicker } from '@/components/kds/kitchen-store-picker';
import { EmptyState } from '@/components/shared/empty-state';
import { requirePermission } from '@/server/auth';
import { PANEL_APPS, panelAppMetadata } from '@/lib/pwa/manifest';
import { kdsQueryKeys } from '@/lib/query/keys/kds';
import { Permission, singleScreenHome, tenantAccessScope } from '@/server/permissions';
import { getKdsSnapshot } from '@/server/services/kds-query.service';
import { getExtraPrepSummary } from '@/server/services/extra-prep.service';
import { getOptionStockSummary } from '@/server/services/option-stock.service';
import {
  getActiveStoreContext,
  listAccessibleStores,
} from '@/server/services/store-context.service';

export const metadata: Metadata = {
  title: 'Tela da cozinha',
  // A cozinha é instalada como app próprio, separado do painel.
  ...panelAppMetadata('cozinha'),
};

export const viewport: Viewport = {
  themeColor: PANEL_APPS.cozinha.themeColor,
};

export default async function KdsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { tenantRole } = await requirePermission(Permission.OPERATE_KITCHEN);
  // Quem é só da cozinha não tem menu: escolhe a loja e sai por aqui mesmo.
  const kitchenOnly = singleScreenHome(tenantRole) !== null;
  const stores = kitchenOnly
    ? (await listAccessibleStores({ pageSize: 100 }, Permission.OPERATE_KITCHEN)).items
    : [];
  const context = await getActiveStoreContext(Permission.OPERATE_KITCHEN);
  if (kitchenOnly && stores.length > 1) {
    if (!context || (await searchParams).loja === 'escolher') {
      return <KitchenStorePicker stores={stores} />;
    }
  }
  if (!context) redirect('/dashboard/stores');
  // Dentro do escopo do app Cozinha: sem o recurso, explica em vez de sair do app.
  if (!context.store.entitlement?.kdsEnabled) {
    if (!kitchenOnly) return <FeatureNotIncluded feature="kds" />;
    return (
      <main className="mx-auto max-w-lg px-4 py-8">
        <EmptyState
          title="Tela da cozinha indisponível"
          description={`O plano da ${context.store.name} não inclui a Tela da cozinha. Avise o proprietário.`}
          {...(stores.length > 1
            ? { actionLabel: 'Escolher outra loja', actionHref: '/dashboard/kds?loja=escolher' }
            : {})}
        />
      </main>
    );
  }

  const [initialSnapshot, stock, extraPrep] = await Promise.all([
    getKdsSnapshot({
      tenantId: context.session.tenantId,
      storeId: context.store.id,
      estimatedTimeMaxMinutes: context.store.settings?.estimatedTimeMaxMinutes ?? 50,
    }),
    // Um atalho a mais não pode derrubar a tela da cozinha.
    getOptionStockSummary({
      tenantId: context.session.tenantId,
      storeId: context.store.id,
    }).catch(() => null),
    getExtraPrepSummary({
      tenantId: context.session.tenantId,
      storeId: context.store.id,
    }).catch(() => null),
  ]);
  const authorizationScope = tenantAccessScope(context.session.userId, context.session);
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
        outToday={stock?.names.length ?? 0}
        extraPrep={extraPrep}
        kitchenOnly={kitchenOnly ? { canSwitchStore: stores.length > 1 } : undefined}
      />
    </HydrationBoundary>
  );
}
