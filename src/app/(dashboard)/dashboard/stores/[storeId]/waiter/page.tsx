import { FeatureNotIncluded } from '@/components/dashboard/feature-not-included';
import { PageHeader } from '@/components/shared/page-header';
import { loadStorePageData } from '@/features/stores/page-access';
import { TableServiceSettingsForm } from '@/features/table-bill/table-service-settings-form';
import { getTableServiceSettings } from '@/server/services/table-service-settings.service';

export const metadata = { title: 'Atendimento nas mesas' };

export default async function StoreTableServicePage({
  params,
}: {
  params: Promise<{ storeId: string }>;
}) {
  const { storeId } = await params;
  const { settings, included, canEdit } = await loadStorePageData(() =>
    getTableServiceSettings(storeId),
  );

  return (
    <div>
      <PageHeader
        title="Atendimento nas mesas"
        description="Escolha quem recebe a conta e se a loja cobra taxa de serviço."
        backHref={`/dashboard/stores/${storeId}`}
      />
      {included ? (
        <TableServiceSettingsForm storeId={storeId} initialSettings={settings} canEdit={canEdit} />
      ) : (
        <FeatureNotIncluded feature="dineInQr" />
      )}
    </div>
  );
}
