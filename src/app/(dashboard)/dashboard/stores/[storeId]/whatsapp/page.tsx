import { notFound } from 'next/navigation';

import { StoreWhatsappWorkspace } from '@/features/store-whatsapp/components/store-whatsapp-workspace';
import { loadStorePageData } from '@/features/stores/page-access';
import {
  getStoreWhatsappSetup,
  isStoreWhatsappEnabled,
} from '@/server/services/store-whatsapp.service';

export const metadata = { title: 'WhatsApp da loja' };

export default async function StoreWhatsappPage({
  params,
}: {
  params: Promise<{ storeId: string }>;
}) {
  if (!isStoreWhatsappEnabled()) notFound();
  const { storeId } = await params;
  const setup = await loadStorePageData(() => getStoreWhatsappSetup(storeId));
  return <StoreWhatsappWorkspace key={setup.storeId} setup={setup} />;
}
