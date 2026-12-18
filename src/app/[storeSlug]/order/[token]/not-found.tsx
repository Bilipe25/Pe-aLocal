'use client';

import { SearchX } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';

/**
 * Link de acompanhamento errado: quem chega aqui procura um pedido, não "uma
 * página". Leva direto aos pedidos lembrados no aparelho e ao cardápio.
 */
export default function OrderNotFound() {
  const params = useParams<{ storeSlug?: string }>();
  const storeHref = params.storeSlug ? `/${encodeURIComponent(params.storeSlug)}` : '/';

  return (
    <div className="storefront-page-bottom-safe bg-papel min-h-screen">
      <main className="mx-auto flex min-h-[70vh] max-w-md flex-col items-center justify-center px-4 py-12 text-center">
        <div className="bg-kraft/50 text-text-muted flex h-14 w-14 items-center justify-center rounded-full">
          <SearchX className="h-6 w-6" aria-hidden="true" />
        </div>
        <h1 className="font-display text-tinta mt-4 text-xl font-bold">
          Não encontramos este pedido
        </h1>
        <p className="text-text-muted mt-2 max-w-sm text-sm">
          O link pode estar incompleto. Seus pedidos feitos neste aparelho ficam em Meus pedidos.
        </p>
        <div className="mt-5 grid w-full max-w-xs gap-2">
          <Link
            href={`${storeHref === '/' ? '' : storeHref}/orders`}
            className="storefront-primary-action inline-flex min-h-11 items-center justify-center px-4 py-2 font-medium"
          >
            Ver meus pedidos
          </Link>
          <Link
            href={storeHref}
            className="text-tinta inline-flex min-h-11 items-center justify-center px-4 py-2 text-sm font-semibold underline-offset-4 hover:underline"
          >
            Voltar ao cardápio
          </Link>
        </div>
      </main>
    </div>
  );
}
