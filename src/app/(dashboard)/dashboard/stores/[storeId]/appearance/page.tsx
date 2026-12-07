import { ExternalLink } from 'lucide-react';
import Link from 'next/link';

import { CustomizationEditor } from '@/components/admin/customization-editor';
import { PageHeader } from '@/components/shared/page-header';
import { toCustomizationEditorProps } from '@/features/customization/editor-props';
import { loadStorePageData } from '@/features/stores/page-access';
import { requireTenantStoreAccess } from '@/server/auth';
import { Permission } from '@/server/permissions';
import { getAdminCustomizationData } from '@/server/services/store-customization.service';

export const metadata = { title: 'Aparência do cardápio' };

export default async function StoreAppearancePage({
  params,
}: {
  params: Promise<{ storeId: string }>;
}) {
  const { storeId } = await params;
  const { tenantId, data } = await loadStorePageData(async () => {
    const { session } = await requireTenantStoreAccess(storeId, Permission.EDIT_STOREFRONT_DISPLAY);
    return {
      tenantId: session.tenantId,
      data: await getAdminCustomizationData(session.tenantId, storeId),
    };
  });
  const { key: editorKey, ...editorProps } = toCustomizationEditorProps(tenantId, storeId, data);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Aparência do cardápio"
        description="Logo, capa, cores, fontes e banners. Edite, veja a prévia e publique quando quiser."
        backHref={`/dashboard/stores/${storeId}`}
        actions={
          <Link
            href={`/${data.store.slug}`}
            target="_blank"
            rel="noreferrer"
            className="border-border text-text-secondary hover:bg-surface-secondary inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md border px-3 py-2 text-sm"
          >
            Ver cardápio <ExternalLink className="h-4 w-4" aria-hidden="true" />
          </Link>
        }
      />
      <CustomizationEditor key={editorKey} mode="merchant" {...editorProps} />
    </div>
  );
}
