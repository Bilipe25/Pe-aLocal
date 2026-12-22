import { PosWorkspace } from '@/features/pos/components/pos-workspace';
import { getPosWorkspace } from '@/server/services/pos-order.service';
import { FeatureNotIncluded } from '@/components/dashboard/feature-not-included';
import { isActiveStoreFeatureIncluded } from '@/server/services/store-feature-gate';

export const metadata = { title: 'PDV — Novo pedido' };

export default async function PosPage({
  searchParams,
}: {
  searchParams: Promise<{ mesa?: string | string[] }>;
}) {
  if (!(await isActiveStoreFeatureIncluded('pos'))) {
    return <FeatureNotIncluded feature="pos" />;
  }
  const [workspace, { mesa }] = await Promise.all([getPosWorkspace(), searchParams]);
  return (
    <PosWorkspace
      initialData={workspace}
      initialTableId={typeof mesa === 'string' ? mesa : undefined}
    />
  );
}
