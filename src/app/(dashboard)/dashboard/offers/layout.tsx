import { redirect } from 'next/navigation';

import { AuthorizationError } from '@/server/errors';
import { Permission } from '@/server/permissions';
import { getActiveStoreContext } from '@/server/services/store-context.service';

// Quem não pode ver ofertas (ex.: atendente) volta ao painel, como em Cupons,
// em vez de cair na tela de erro genérica.
export default async function OffersLayout({ children }: { children: React.ReactNode }) {
  let context;
  try {
    context = await getActiveStoreContext(Permission.VIEW_OFFERS);
  } catch (error) {
    if (error instanceof AuthorizationError) redirect('/dashboard');
    throw error;
  }
  if (!context) redirect('/dashboard/stores');

  return children;
}
