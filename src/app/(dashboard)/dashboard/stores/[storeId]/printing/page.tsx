import { PageHeader } from '@/components/shared/page-header';
import { PrintSettingsForm } from '@/features/printing/print-settings-form';
import { loadStorePageData } from '@/features/stores/page-access';
import { getSiteUrl } from '@/lib/storefront/urls';
import { requireTenantStoreAccess } from '@/server/auth';
import { Permission } from '@/server/permissions';
import { getPrintSettings, isAutoPrintIncluded } from '@/server/services/order-printing.service';

export const metadata = { title: 'Impressão de comandas' };

export default async function StorePrintingPage({
  params,
}: {
  params: Promise<{ storeId: string }>;
}) {
  const { storeId } = await params;
  const { settings, included } = await loadStorePageData(async () => {
    const { session, store } = await requireTenantStoreAccess(
      storeId,
      Permission.MANAGE_ORDER_PRINTING,
    );
    const scope = { tenantId: session.tenantId, storeId: store.id };
    const [settings, included] = await Promise.all([
      getPrintSettings(scope),
      isAutoPrintIncluded(scope),
    ]);
    return { settings, included };
  });

  return (
    <div>
      <PageHeader
        title="Impressão de comandas"
        description="Escolha o papel, as vias e o computador que imprime sozinho."
        backHref={`/dashboard/stores/${storeId}`}
      />
      <PrintSettingsForm
        storeId={storeId}
        initialSettings={settings}
        autoPrintIncluded={included}
        panelUrl={new URL('/dashboard/orders', getSiteUrl()).toString()}
      />
    </div>
  );
}
