import { ArrowLeft, ExternalLink } from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import { TenantAccessError } from '@/server/errors';
import { DayClosingSwitch } from '@/components/admin/day-closing-switch';
import { CustomizationEditor } from '@/components/admin/customization-editor';
import { toCustomizationEditorProps } from '@/features/customization/editor-props';
import { getAdminCustomizationData } from '@/server/services/store-customization.service';
import { getAdminDayClosing } from '@/server/services/store-day-settings.service';

export const metadata = { title: 'Personalização da loja' };

const STORE_STATUS_LABELS = { OPEN: 'aberta', CLOSED: 'fechada', PAUSED: 'pausada' } as const;

export default async function AdminStoreCustomizationPage({
  params,
}: {
  params: Promise<{ id: string; storeId: string }>;
}) {
  const { id: tenantId, storeId } = await params;

  let data;
  try {
    data = await getAdminCustomizationData(tenantId, storeId);
  } catch (error) {
    if (error instanceof TenantAccessError) notFound();
    throw error;
  }

  const dayClosing = await getAdminDayClosing(tenantId, storeId);
  const { store } = data;
  const { key: editorKey, ...editorProps } = toCustomizationEditorProps(tenantId, storeId, data);

  return (
    <div className="space-y-6">
      <Link
        href={`/admin/tenants/${tenantId}`}
        className="text-text-secondary hover:text-brand-600 inline-flex min-h-11 items-center gap-1 text-sm"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Voltar para {store.tenant.name}
      </Link>

      <header className="border-border bg-surface rounded-xl border p-6 shadow-sm">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
          <div>
            <p className="text-brand-600 text-sm font-medium">Personalização por loja</p>
            <h1 className="text-text-primary mt-1 text-2xl font-bold">{store.name}</h1>
            <p className="text-text-secondary mt-1 text-sm">
              /{store.slug} · {STORE_STATUS_LABELS[store.status]} pela equipe ·{' '}
              {store.isActive ? 'ativa' : 'desativada pela plataforma'}
            </p>
            <p className="text-text-muted mt-2 max-w-2xl text-xs">
              O nome e o endereço do aplicativo instalável vêm dos dados gerais da loja. A equipe da
              loja pode alterá-los em Configurações › Geral.
            </p>
          </div>
          <Link
            href={`/${store.slug}`}
            target="_blank"
            rel="noreferrer"
            className="border-border text-text-secondary hover:bg-surface-secondary inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md border px-3 py-2 text-sm"
          >
            Visualizar cardápio <ExternalLink className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
      </header>

      <DayClosingSwitch tenantId={tenantId} storeId={storeId} enabled={dayClosing} />

      <CustomizationEditor key={editorKey} mode="admin" {...editorProps} />
    </div>
  );
}
