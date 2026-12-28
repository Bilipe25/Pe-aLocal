'use client';

import { Loader2 } from 'lucide-react';
import Link from 'next/link';
import { createPortal } from 'react-dom';

import { Button } from '@/components/ui/button';

/** Aparece enquanto não se sabe se o pedido foi criado. A tela atrás fica parada. */
export function PosSubmissionStatus({
  reason,
  onCheckNow,
}: {
  reason: 'offline' | 'session';
  onCheckNow: () => void;
}) {
  return createPortal(
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-[55] flex justify-center p-3 sm:inset-y-0 sm:items-center">
      <section
        role="alertdialog"
        aria-labelledby="pos-checking-title"
        aria-describedby="pos-checking-text"
        className="border-border bg-surface shadow-elevated pointer-events-auto w-full max-w-md rounded-2xl border p-5"
      >
        <h2 id="pos-checking-title" className="flex items-center gap-2 text-lg font-bold">
          <Loader2 className="h-5 w-5 shrink-0 animate-spin" aria-hidden="true" />
          Conferindo se o pedido foi enviado
        </h2>
        <p id="pos-checking-text" className="text-text-secondary mt-2 text-sm">
          {reason === 'session'
            ? 'Seu acesso a esta loja terminou. Entre de novo com a mesma conta para saber se o pedido foi enviado.'
            : 'A resposta ainda não chegou. Não monte o pedido de novo: assim que a internet voltar, o resultado aparece aqui.'}
        </p>
        <div className="mt-4 grid gap-2">
          {reason === 'session' ? (
            <Button asChild size="lg">
              <Link href="/login">Entrar de novo</Link>
            </Button>
          ) : null}
          <Button size="lg" variant="outline" onClick={onCheckNow}>
            Conferir agora
          </Button>
        </div>
      </section>
    </div>,
    document.body,
  );
}
