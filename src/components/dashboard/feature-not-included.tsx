import Link from 'next/link';
import { LockKeyhole } from 'lucide-react';
import type { ReactNode } from 'react';

import {
  STORE_FEATURE_DEFINITIONS,
  type StoreFeatureKey,
} from '@/domain/entitlements/store-features';

/**
 * Tela mostrada quando a loja abre um recurso que não está no plano dela
 * (link antigo, atalho do app instalado, favorito). Substitui a tela de erro
 * genérica e o redirecionamento silencioso.
 */
export function FeatureNotIncluded({
  feature,
  note,
}: {
  feature: StoreFeatureKey;
  /** Situação que continua valendo mesmo sem o recurso (ex.: benefícios já emitidos). */
  note?: ReactNode;
}) {
  const definition = STORE_FEATURE_DEFINITIONS[feature];
  return (
    <section
      aria-labelledby="feature-not-included-title"
      className="border-border bg-surface mx-auto mt-6 max-w-xl rounded-xl border p-6 text-center shadow-sm"
    >
      <span className="bg-surface-secondary text-text-secondary mx-auto flex size-12 items-center justify-center rounded-full">
        <LockKeyhole className="size-6" aria-hidden="true" />
      </span>
      <h1 id="feature-not-included-title" className="text-text-primary mt-4 text-xl font-bold">
        {definition.label} não está no plano desta loja
      </h1>
      <p className="text-text-secondary mt-2 text-sm">
        {definition.description} Para liberar, fale com o suporte PedidoLocal.
      </p>
      {note ? (
        <p
          className="border-border bg-surface-secondary text-text-primary mt-4 rounded-lg border p-3 text-sm"
          role="note"
        >
          {note}
        </p>
      ) : null}
      <div className="mt-5 flex flex-col justify-center gap-2 sm:flex-row">
        <Link
          href="/dashboard/plan"
          className="bg-brand-600 hover:bg-brand-700 focus-visible:ring-brand-500 inline-flex min-h-11 items-center justify-center rounded-md px-4 text-sm font-semibold text-white focus-visible:ring-2 focus-visible:outline-none"
        >
          Ver o plano da loja
        </Link>
        <Link
          href="/dashboard"
          className="border-border text-text-primary hover:bg-surface-secondary focus-visible:ring-brand-500 inline-flex min-h-11 items-center justify-center rounded-md border px-4 text-sm font-medium focus-visible:ring-2 focus-visible:outline-none"
        >
          Voltar ao início
        </Link>
      </div>
    </section>
  );
}
