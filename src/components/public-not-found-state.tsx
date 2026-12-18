import Link from 'next/link';
import { House } from 'lucide-react';

import { Illustration } from '@/components/shared/illustrations';

export function PublicNotFoundState() {
  return (
    <main className="bg-papel text-tinta flex min-h-screen items-center justify-center px-4 py-12">
      <section className="animate-rise w-full max-w-md text-center">
        <Illustration name="table" className="mx-auto h-24 w-28" />
        <h1 className="font-display mt-3 text-[2rem] leading-tight font-semibold text-balance">
          Não encontramos esta página
        </h1>
        <p className="text-text-muted mt-3 text-sm leading-6 text-pretty">
          O endereço pode estar incorreto ou não estar mais disponível.
        </p>
        <Link
          href="/"
          className="bg-brand-600 hover:bg-brand-700 focus-visible:ring-brand-600 mt-6 inline-flex min-h-11 items-center justify-center rounded-lg px-4 py-2 text-sm font-semibold text-white transition-colors focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
        >
          <House className="mr-2 h-4 w-4" aria-hidden="true" />
          Voltar ao início
        </Link>
      </section>
    </main>
  );
}
