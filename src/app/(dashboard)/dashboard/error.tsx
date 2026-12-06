'use client';

import { AppErrorState } from '@/components/shared/app-error-state';

export default function DashboardError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <AppErrorState
      error={error}
      reset={reset}
      scope="DASHBOARD"
      title="Não foi possível carregar esta tela"
      description="Os dados da loja não foram alterados. Tente novamente; se continuar, informe o código abaixo ao suporte."
      homeHref="/dashboard"
      homeLabel="Voltar ao painel"
    />
  );
}
