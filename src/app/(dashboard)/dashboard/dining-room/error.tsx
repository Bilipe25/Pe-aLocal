'use client';

import { AccessDeniedState } from '@/components/dashboard/access-denied-state';
import { Button } from '@/components/ui/button';
import { isAccessDenied } from '@/lib/access-denied';

export default function DiningRoomError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  if (isAccessDenied(error)) return <AccessDeniedState reset={reset} />;
  return (
    <main className="mx-auto w-full max-w-2xl px-4 py-16 sm:px-6" role="alert">
      <h1 className="font-display text-text-primary text-2xl font-bold">
        Não foi possível abrir o salão
      </h1>
      <p className="text-text-secondary mt-2">
        Os pedidos continuam seguros. Tente carregar a visão operacional novamente.
      </p>
      <Button type="button" className="mt-6" onClick={reset}>
        Tentar novamente
      </Button>
    </main>
  );
}
