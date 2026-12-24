'use client';

import { AccessDeniedState } from '@/components/dashboard/access-denied-state';
import { AppErrorState } from '@/components/shared/app-error-state';
import { isAccessDenied } from '@/lib/access-denied';

export default function DashboardError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  if (isAccessDenied(error)) return <AccessDeniedState reset={reset} />;
  return (
    <AppErrorState
      error={error}
      reset={reset}
      scope="DASHBOARD"
      title="Não foi possível carregar esta tela"
      description="Os dados da loja não foram alterados. Tente novamente. Se o problema continuar, entre em contato com o suporte."
      homeHref="/dashboard"
      homeLabel="Voltar ao painel"
    />
  );
}
