'use client';

import { AppErrorState } from '@/components/shared/app-error-state';

export default function RootError({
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
      scope="APP"
      title="Não foi possível carregar esta página"
      description="Algo falhou do nosso lado e nada foi alterado. Tente novamente em instantes."
      homeHref="/"
      homeLabel="Ir para o início"
      fullPage
    />
  );
}
