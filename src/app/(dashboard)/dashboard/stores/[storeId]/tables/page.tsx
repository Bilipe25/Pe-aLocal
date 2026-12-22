import { PageHeader } from '@/components/shared/page-header';
import { DiningTablesManager } from '@/features/dining-tables/dining-tables-manager';
import { loadStorePageData } from '@/features/stores/page-access';
import { getPublicStoreShellBySlug } from '@/server/queries/public-store';
import { getDiningTablesPage } from '@/server/services/dining-table.service';
import { getSiteUrl } from '@/lib/storefront/urls';

export const metadata = { title: 'Mesas e QR Codes' };

export default async function DiningTablesPage({
  params,
}: {
  params: Promise<{ storeId: string }>;
}) {
  const { storeId } = await params;
  const data = await loadStorePageData(() => getDiningTablesPage(storeId));
  const shell = await getPublicStoreShellBySlug(data.store.slug);
  return (
    <div>
      <PageHeader
        title="Mesas e QR Codes"
        description="Crie um QR por mesa e mantenha o endereço público sob controle."
        backHref={`/dashboard/stores/${storeId}`}
      />
      <DiningTablesManager
        storeId={storeId}
        cardStore={{
          name: data.store.name,
          logoUrl: shell?.customization.assets.logo?.url ?? shell?.logoUrl ?? null,
          color: shell?.customization.config.palette.primary ?? null,
        }}
        enabled={data.enabled}
        canManage={data.canManage}
        acceptsPayment={data.acceptsPayment}
        siteOrigin={getSiteUrl().origin}
        initialTables={data.tables.map((table) => ({
          id: table.id,
          label: table.label,
          sortOrder: table.sortOrder,
          publicToken: table.publicToken,
          isActive: table.isActive,
          version: table.version,
          canDelete: table.canDelete,
        }))}
      />
    </div>
  );
}
