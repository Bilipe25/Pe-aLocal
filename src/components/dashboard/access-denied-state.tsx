'use client';

import { LockKeyhole } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { startTransition, useEffect } from 'react';

import { EmptyState } from '@/components/shared/empty-state';
import { ACCESS_CHANGED_WINDOW_EVENT } from '@/lib/access-denied';

/** Tela aberta por quem não tem, ou deixou de ter, a permissão dela. */
export function AccessDeniedState({ reset }: { reset: () => void }) {
  const router = useRouter();

  // Se a permissão voltar com a tela aberta, ela carrega sozinha.
  useEffect(() => {
    const retry = () =>
      startTransition(() => {
        router.refresh();
        reset();
      });
    window.addEventListener(ACCESS_CHANGED_WINDOW_EVENT, retry);
    return () => window.removeEventListener(ACCESS_CHANGED_WINDOW_EVENT, retry);
  }, [reset, router]);

  return (
    <div role="alert" className="py-8">
      <EmptyState
        icon={<LockKeyhole className="size-7" aria-hidden="true" />}
        title="Seu acesso não inclui esta tela"
        description="Se você precisa dela, peça ao proprietário da loja para liberar."
        actionLabel="Voltar ao início"
        actionHref="/dashboard"
      />
    </div>
  );
}
