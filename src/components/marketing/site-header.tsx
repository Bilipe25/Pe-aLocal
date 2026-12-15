import Link from 'next/link';

import { Container } from './primitives';

const NAV_ITEMS = [
  { href: '#recursos', label: 'Recursos' },
  { href: '#como-funciona', label: 'Como funciona' },
  { href: '#economia', label: 'Calculadora' },
  { href: '#precos', label: 'Preços' },
  { href: '#duvidas', label: 'Dúvidas' },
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

export function SiteHeader() {
  return (
    <header className="border-border/70 bg-papel/85 supports-[backdrop-filter]:bg-papel/75 sticky top-0 z-30 border-b backdrop-blur-md">
      <Container className="flex min-h-16 items-center justify-between gap-2 px-4 sm:gap-4 sm:px-6">
        <Link
          href="/"
          className="flex min-h-11 shrink-0 items-center rounded-lg focus-visible:outline-offset-4"
          aria-label="PedidoLocal, página inicial"
        >
          <BrandMark />
        </Link>

        <nav aria-label="Seções da página" className="hidden lg:block">
          <ul className="flex items-center gap-1">
            {NAV_ITEMS.map((item) => (
              <li key={item.href}>
                <a
                  href={item.href}
                  className="text-text-secondary hover:text-text-primary hover:bg-surface-secondary inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-medium transition-colors"
                >
                  {item.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="flex items-center gap-1 sm:gap-2">
          <Link
            href="/login"
            className="text-text-secondary hover:text-text-primary inline-flex min-h-11 items-center rounded-lg px-2 text-sm font-medium transition-colors sm:px-3"
          >
            Entrar
          </Link>
          <Link
            href="/comecar"
            data-track="cta_click"
            data-track-location="header"
            className="bg-brand-600 hover:bg-brand-700 inline-flex min-h-11 items-center rounded-xl px-3 text-sm font-semibold whitespace-nowrap text-white transition-colors sm:px-4"
          >
            <span className="sm:hidden">Começar grátis</span>
            <span className="hidden sm:inline">Quero minha loja</span>
          </Link>
        </div>
      </Container>
    </header>
  );
}
