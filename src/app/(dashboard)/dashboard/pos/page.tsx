import { PosWorkspace } from '@/features/pos/components/pos-workspace';
import { getPosWorkspace } from '@/server/services/pos-order.service';
import { FeatureNotIncluded } from '@/components/dashboard/feature-not-included';
import { isActiveStoreFeatureIncluded } from '@/server/services/store-feature-gate';

export const metadata = { title: 'PDV — Novo pedido' };

export default async function PosPage() {
  if (!(await isActiveStoreFeatureIncluded('pos'))) {
    return <FeatureNotIncluded feature="pos" />;
  }
  const workspace = await getPosWorkspace();
  return <PosWorkspace initialData={workspace} />;
}
