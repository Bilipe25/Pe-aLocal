import Link from 'next/link';

import { Container } from './primitives';

const NAV_ITEMS = [
  { href: '/#como-funciona', label: 'Como funciona' },
  { href: '/#precos', label: 'Planos' },
  { href: '/#economia', label: 'Calculadora' },

  { href: '/#duvidas', label: 'Dúvidas' },
] as const;

export function BrandMark({ tone = 'light' }: { tone?: 'light' | 'dark' }) {
  return (
    <span className="flex items-center gap-2">
      {/* eslint-disable-next-line @next/next/no-img-element -- ícone estático já otimizado */}
      <img
        src="/pwa/pedidolocal-icon-v1-192.png"
        alt=""
        width={36}
        height={36}
        className="h-8 w-8 sm:h-9 sm:w-9"
      />
      <span
        className={`font-display text-lg font-bold tracking-tight sm:text-xl ${tone === 'dark' ? 'text-papel' : 'text-text-primary'}`}
      >
        Pedido<span className={tone === 'dark' ? 'text-brand-400' : 'text-brand-600'}>Local</span>
      </span>
    </span>
  );
}

export function SiteHeader({ signup = false }: { signup?: boolean }) {
  return (
    <header className="border-border sticky top-0 z-30 border-b bg-[#fffaf2]">
      <Container className="flex min-h-16 max-w-7xl items-center justify-between gap-2 max-[360px]:px-3 lg:min-h-20">
        <Link
          href="/"
          aria-label="PedidoLocal, página inicial"
          className="flex min-h-11 items-center"
        >
          <BrandMark />
        </Link>
        {!signup && (
          <nav aria-label="Seções da página" className="hidden gap-7 lg:flex">
            {NAV_ITEMS.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="hover:text-brand-700 flex min-h-11 items-center font-medium"
              >
                {item.label}
              </Link>
            ))}
          </nav>
        )}
        <div className="flex gap-4 text-sm font-semibold lg:text-base">
          {!signup && (
            <Link href="/#precos" className="flex min-h-11 items-center lg:hidden">
              Planos
            </Link>
          )}
          <Link href="/login" className="hover:text-brand-700 flex min-h-11 items-center">
            Entrar
          </Link>
        </div>
      </Container>
    </header>
  );
}
