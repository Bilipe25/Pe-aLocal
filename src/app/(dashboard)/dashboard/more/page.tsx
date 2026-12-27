import { redirect } from 'next/navigation';

import { MoreMenu } from '@/components/dashboard/more-menu';
import { requireTenantMember } from '@/server/auth';
import { singleScreenHome } from '@/server/permissions';

export const metadata = { title: 'Mais' };

export default async function MorePage() {
  const { tenantRole } = await requireTenantMember();
  const ownScreen = singleScreenHome(tenantRole);
  if (ownScreen) redirect(ownScreen);
  return <MoreMenu />;
}
