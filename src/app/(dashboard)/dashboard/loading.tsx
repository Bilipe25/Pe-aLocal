import { DashboardRouteSkeleton } from '@/components/dashboard/route-skeleton';

/**
 * Fica dentro do painel (menu e cabeçalho continuam na tela): é o que aparece no
 * mesmo instante do clique ao trocar de página.
 */
export default function DashboardPageLoading() {
  return <DashboardRouteSkeleton />;
}
