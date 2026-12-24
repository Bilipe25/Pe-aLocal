'use client';
import { useSelection } from './plan-selection';
import { CircleCheck, ArrowUpRight } from 'lucide-react';
import Link from 'next/link';
import { DEMO_STORE_PATH } from '@/content/marketing';
import { formatPlanPrice, formatTrialDays } from '@/domain/billing/site-offer';
import { ArrowCta, Container } from './primitives';

export function DemoLink({ location }: { location: string }) {
  return (
    <Link
      href={location === 'hero' ? '#como-funciona' : DEMO_STORE_PATH}
      data-track="demo_click"
      data-track-location={location}
      className="flex min-h-13 items-center justify-center gap-2 text-[15px] font-semibold underline-offset-4 hover:underline"
    >
      {location === 'hero' ? 'Simular um pedido' : 'Ver cardápio de exemplo'}{' '}
      <ArrowUpRight size={18} aria-hidden />
    </Link>
  );
}
export function Hero() {
  const { plan, plans, trialDays } = useSelection();
  const isLowest = plans.every((item) => plan.monthlyPriceCents <= item.monthlyPriceCents);
  return (
    <section aria-labelledby="hero-title">
      <Container className="grid max-w-7xl items-center pt-7 pb-3 lg:grid-cols-[1.1fr_1fr] lg:gap-8 lg:py-14">
        <div>
          <h1
            id="hero-title"
            className="font-display text-[clamp(2.15rem,11.2vw,4rem)] leading-[1.01] font-bold tracking-[-0.035em] lg:text-[clamp(3.5rem,5.25vw,4.75rem)]"
          >
            Venda pelo seu
            <br />
            cardápio digital.
            <br />
            <span className="text-brand-600">Sem comissão.</span>
          </h1>
          <p className="text-text-secondary mt-4 mb-5 max-w-[32rem] text-[17px] leading-[1.45] tracking-[-0.014em] lg:my-7 lg:text-xl">
            Você compartilha o link. Seu cliente pede pelo celular e o pedido chega no seu painel.
          </p>
          <div className="flex flex-wrap items-center gap-x-5">
            <ArrowCta
              href={'/comecar?plano=' + plan.slug}
              trackLocation="hero"
              className="min-h-13 w-full px-3 shadow-none lg:min-h-14 lg:w-auto lg:px-6"
            >
              Testar grátis por {formatTrialDays(trialDays)}
            </ArrowCta>
            <div className="hidden lg:block">
              <DemoLink location="hero" />
            </div>
          </div>
          <p className="text-text-secondary mt-3 text-center text-sm tracking-tight lg:text-left lg:text-base">
            Sem cartão. Depois,{' '}
            <a className="font-semibold underline underline-offset-4" href="#precos">
              {isLowest ? 'a partir de ' : plan.name + ' por '}
              {formatPlanPrice(plan.monthlyPriceCents)}/mês
            </a>
            .
          </p>
        </div>
        <div className="mt-5 lg:mt-0">
          <figure className="relative">
            {/* eslint-disable-next-line @next/next/no-img-element -- arquivos WebP locais com tamanhos próprios */}
            <img
              src="/marketing/balcao-720.webp"
              srcSet="/marketing/balcao-720.webp 720w, /marketing/balcao-1200.webp 1200w"
              sizes="(min-width: 1024px) 570px, 100vw"
              width="720"
              height="720"
              fetchPriority="high"
              alt="Comerciante embalando um pedido no balcão de uma hamburgueria."
              className="aspect-[1.15] w-full rounded-2xl object-cover object-[50%_42%] sm:max-lg:aspect-[1.6] lg:aspect-square"
            />
            <figcaption className="mk-print bg-papel absolute bottom-5 left-3.5 rounded-t-lg p-3.5 text-sm shadow-md after:absolute after:inset-x-0 after:top-full after:h-2 after:bg-[radial-gradient(circle_at_top,var(--color-papel)_68%,transparent_70%)] after:bg-size-[12px_9px] lg:bottom-8 lg:left-6 lg:p-5 lg:text-base">
              <span className="sr-only">Exemplo de pedido.</span>
              <strong className="flex items-center gap-1.5 text-[#296044]">
                <CircleCheck size={18} aria-hidden /> Pedido recebido
              </strong>
              <p className="text-text-secondary mt-1">2 × X-Burguer Clássico</p>
              <div className="border-border mt-2 flex justify-between gap-6 border-t border-dashed pt-2 font-mono font-bold">
                <span>#0042</span>R$ 49,80
              </div>
            </figcaption>
          </figure>
          <div className="lg:hidden">
            <DemoLink location="hero" />
          </div>
        </div>
      </Container>
    </section>
  );
}
