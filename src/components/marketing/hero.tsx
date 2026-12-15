import { Check } from 'lucide-react';
import Link from 'next/link';

import { DEMO_STORE_PATH, LOWEST_MONTHLY_PRICE, TRIAL_LABEL, formatBRL } from '@/content/marketing';

import { ArrowCta, Container, ctaSecondaryClass } from './primitives';

export function PhoneFrame({
  className,
  priority = false,
}: {
  className?: string;
  priority?: boolean;
}) {
  return (
    <div
      className={`bg-tinta relative rounded-[2.75rem] p-2.5 shadow-[0_40px_80px_-30px_rgb(36_28_21/0.55),0_0_0_1px_rgb(36_28_21/0.08)] ${className ?? ''}`}
    >
      <div
        aria-hidden="true"
        className="bg-tinta absolute top-2.5 left-1/2 z-10 h-6 w-28 -translate-x-1/2 rounded-b-2xl"
      />
      <div className="overflow-hidden rounded-[2.2rem] bg-white">
        {/* eslint-disable-next-line @next/next/no-img-element -- captura estática com srcset próprio */}
        <img
          src="/marketing/loja-demo-celular.webp"
          srcSet="/marketing/loja-demo-celular.webp 390w, /marketing/loja-demo-celular@2x.webp 780w"
          sizes="(min-width: 1024px) 300px, 260px"
          width={390}
          height={844}
          alt="Cardápio digital da hamburgueria de demonstração aberto no celular, com busca, categorias e destaques."
          className="block h-auto w-full"
          fetchPriority={priority ? 'high' : 'auto'}
          loading={priority ? 'eager' : 'lazy'}
          decoding="async"
        />
      </div>
    </div>
  );
}

export function Hero() {
  return (
    <section aria-labelledby="hero-title" className="mk-hero-glow relative overflow-hidden">
      <Container className="grid items-center gap-14 pt-12 pb-16 sm:pt-16 lg:grid-cols-[1.08fr_0.92fr] lg:gap-10 lg:pt-20 lg:pb-24">
        <div className="min-w-0">
          <p className="border-brand-200 bg-brand-50 text-brand-700 inline-flex items-center gap-2 rounded-full border px-3 py-1 text-sm font-semibold">
            <span aria-hidden="true" className="bg-erva h-2 w-2 rounded-full" />
            Cardápio digital e pedidos para restaurantes
          </p>

          <h1
            id="hero-title"
            className="font-display mt-6 text-[2.6rem] leading-[1.02] font-bold tracking-[-0.03em] text-balance sm:text-6xl lg:text-[4.25rem]"
          >
            Venda direto pelo seu cardápio.{' '}
            <span className="text-brand-600">Sem comissão por pedido.</span>
          </h1>

          <p className="text-text-secondary mt-6 max-w-xl text-lg leading-8 text-pretty">
            Cardápio digital, pedidos com Pix, entrega por bairro, mesas com QR Code e tela da
            cozinha num só lugar. Você paga uma mensalidade fixa, e o lucro de cada pedido fica com
            você.
          </p>

          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <ArrowCta href="/comecar" trackLocation="hero">
              Quero minha loja
            </ArrowCta>
            <Link
              href={DEMO_STORE_PATH}
              className={ctaSecondaryClass}
              data-track="demo_click"
              data-track-location="hero"
            >
              Ver uma loja funcionando
            </Link>
          </div>

          <ul className="text-text-secondary mt-6 flex flex-wrap gap-x-5 gap-y-2 text-sm font-medium">
            {[TRIAL_LABEL, 'Sem cartão de crédito', 'Sem comissão por pedido'].map((item) => (
              <li key={item} className="flex items-center gap-1.5">
                <Check className="text-erva h-4 w-4" aria-hidden="true" strokeWidth={2.5} />
                {item}
              </li>
            ))}
          </ul>

          <p className="text-text-secondary mt-8 text-sm">
            Planos a partir de{' '}
            <strong className="text-text-primary font-mono text-base">
              {formatBRL(LOWEST_MONTHLY_PRICE)}
            </strong>
            /mês. Menos de R$ 1 por dia.
          </p>
        </div>

        <div className="relative mx-auto w-full max-w-[22rem] min-w-0 lg:max-w-none">
          <div className="relative mx-auto w-[260px] lg:w-[300px]">
            <PhoneFrame priority />

            <div
              aria-hidden="true"
              className="mk-pop-in absolute top-[44%] -left-14 w-56 sm:-left-32 sm:w-60"
              style={{ animationDelay: '0.3s' }}
            >
              <div className="mk-float border-border bg-surface rounded-2xl border p-3.5 shadow-lg">
                <div className="flex items-center justify-between gap-2">
                  <span className="mk-cycle text-xs font-bold">
                    <span className="text-brand-600">Novo pedido</span>
                    <span className="text-azulejo">Em preparo</span>
                    <span className="text-erva">Saiu para entrega</span>
                  </span>
                  <span className="text-text-muted font-mono text-xs font-bold">#0042</span>
                </div>
                <p className="text-text-primary mt-1.5 text-sm font-semibold">
                  2× X-Burger, 1× Batata
                </p>
                <div className="mt-2 flex items-center justify-between gap-2">
                  <span className="font-mono text-sm font-bold">R$ 58,90</span>
                  <span className="bg-success-light text-success rounded-full px-2 py-0.5 text-[11px] font-bold">
                    Pix aprovado
                  </span>
                </div>
              </div>
            </div>

            <div
              aria-hidden="true"
              className="mk-pop-in absolute -right-4 bottom-14 w-44 sm:-right-24 sm:w-52 lg:bottom-24"
              style={{ animationDelay: '0.6s' }}
            >
              <div className="mk-float-delayed bg-kraft text-tinta rounded-2xl p-4 shadow-lg">
                <p className="text-tinta/70 text-xs font-semibold">Comissão por pedido</p>
                <p className="mt-1 font-mono text-2xl font-bold">R$ 0,00</p>
                <div className="mk-dashed text-tinta my-2.5" />
                <p className="text-erva text-xs font-bold">O lucro fica com você</p>
              </div>
            </div>
          </div>
        </div>
      </Container>
    </section>
  );
}
