'use client';

import { useEffect, useSyncExternalStore } from 'react';

import './globals.css';

import { MERCHANT_BRAND_NAME } from '@/lib/brand/merchant-brand';

const MERCHANT_PATH =
  /^\/(?:dashboard|admin|login|convite|forgot-password|reset-password|access-help|access-denied|access-pending)(?:\/|$)/;

const subscribe = () => () => undefined;

/**
 * Último recurso: substitui o layout raiz quando ele próprio falha.
 * Precisa declarar <html> e <body> e não depende de nenhum provider da aplicação.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  // O cardápio do cliente continua com o nome antigo; só a área do lojista usa o novo.
  const merchantArea = useSyncExternalStore(
    subscribe,
    () => MERCHANT_PATH.test(window.location.pathname),
    () => false,
  );

  useEffect(() => {
    console.error('[GLOBAL_ERROR]', { digest: error.digest ?? 'unavailable' });
  }, [error.digest]);

  return (
    <html lang="pt-BR">
      <body className="bg-surface-secondary text-text-primary">
        <main className="flex min-h-dvh items-center justify-center px-4 py-12">
          <section
            role="alert"
            className="bg-surface shadow-card w-full max-w-xl rounded-2xl p-6 sm:p-8"
          >
            <h1 className="text-xl font-semibold">
              O {merchantArea ? MERCHANT_BRAND_NAME : 'PedidoLocal'} não carregou
            </h1>
            <p className="text-text-secondary mt-2 text-sm">
              Algo falhou do nosso lado e nada foi alterado. Tente novamente em instantes.
            </p>
            {error.digest && (
              <p className="text-text-muted mt-3 text-xs">
                Código para o suporte: <span className="font-mono">{error.digest}</span>
              </p>
            )}
            <div className="mt-6 flex flex-col gap-3 sm:flex-row">
              <button
                type="button"
                onClick={reset}
                className="bg-brand-600 hover:bg-brand-700 min-h-11 rounded-lg px-4 text-sm font-semibold text-white"
              >
                Tentar novamente
              </button>
              {/* Navegação completa de propósito: o roteador pode estar quebrado. */}
              {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
              <a
                href="/"
                className="border-border inline-flex min-h-11 items-center justify-center rounded-lg border px-4 text-sm font-medium"
              >
                Ir para o início
              </a>
            </div>
          </section>
        </main>
      </body>
    </html>
  );
}
