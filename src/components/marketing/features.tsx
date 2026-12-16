'use client';
import { useInteractive } from '@/components/shared/use-interactive';

import { useState } from 'react';
import { ArrowUpRight, Sandwich, Pizza, IceCreamBowl, Utensils, Croissant } from 'lucide-react';
import Link from 'next/link';
import { OrderSimulation } from '@/components/shared/order-simulation';
import { trackMarketingEvent } from '@/lib/marketing/analytics';
import { useSelection } from './plan-selection';
import { Container, ArrowCta } from './primitives';

const examples = [
  {
    slug: 'hamburgueria',
    label: 'Hamburgueria',
    shop: 'Burger do Zé',
    icon: Sandwich,
    photo: 'burger',
    name: 'X-Burguer Clássico',
    cents: 2490,
    extra: { name: 'Batata frita', cents: 990 },
    detail: 'Ofereça acompanhamentos e receba cada escolha junto com o pedido.',
  },
  {
    slug: 'pizzaria',
    label: 'Pizzaria',
    shop: 'Forno da Vila',
    icon: Pizza,
    photo: 'pizza',
    name: 'Calabresa grande',
    cents: 4990,
    extra: { name: 'Borda de queijo', cents: 790 },
    detail: 'Cadastre tamanhos e bordas para o cliente montar a pizza pelo celular.',
  },
  {
    slug: 'acai-e-sorvete',
    label: 'Açaí',
    shop: 'Açaí da Praia',
    icon: IceCreamBowl,
    photo: 'acai',
    name: 'Açaí de 400 ml',
    cents: 1890,
    extra: { name: 'Granola extra', cents: 250 },
    detail: 'Organize os complementos e defina quantos o cliente pode escolher.',
  },
  {
    slug: 'marmitaria-e-restaurante',
    label: 'Marmitaria',
    shop: 'Tempero da Ana',
    icon: Utensils,
    photo: 'marmita',
    name: 'Frango grelhado',
    cents: 2200,
    extra: { name: 'Suco de caju', cents: 500 },
    detail: 'Atualize o prato do dia e receba pedidos agendados para o almoço.',
  },
  {
    slug: 'lanchonete-e-padaria',
    label: 'Padaria',
    shop: 'Pão da Esquina',
    icon: Croissant,
    photo: 'padaria',
    name: 'Pão de queijo',
    cents: 450,
    extra: { name: 'Café coado', cents: 400 },
    detail: 'Receba encomendas com horário marcado e organize a retirada no balcão.',
  },
];
export function Features() {
  const interactive = useInteractive();
  const { plan } = useSelection();
  const [item, setItem] = useState(examples[0]!);
  return (
    <section
      id="como-funciona"
      aria-labelledby="demo-title"
      className="scroll-mt-16 bg-[#f4e9d8] lg:scroll-mt-20"
    >
      <Container className="grid max-w-7xl items-center gap-x-12 py-7 max-[360px]:px-3 lg:grid-cols-[1fr_0.95fr] lg:py-14">
        <div>
          <h2
            id="demo-title"
            className="font-display text-[2rem] leading-[1.06] font-bold tracking-tight sm:text-5xl"
          >
            Do link ao balcão.
          </h2>
          <p className="text-text-secondary mt-3 max-w-md lg:text-xl">
            Escolha seu tipo de negócio, monte um pedido e veja como ele chega na loja.
          </p>
          <div
            role="group"
            aria-label="Tipo de negócio"
            className="my-4 flex flex-wrap gap-1.5 lg:my-6 lg:gap-2"
          >
            {examples.map((ex) => (
              <button
                disabled={!interactive}
                key={ex.slug}
                type="button"
                aria-pressed={ex.slug === item.slug}
                onClick={() => {
                  setItem(ex);
                  trackMarketingEvent('demo_segment', { segment: ex.slug });
                }}
                className="aria-pressed:border-tinta aria-pressed:bg-tinta aria-pressed:text-papel flex min-h-11 items-center gap-1.5 rounded-full border border-[#cbbba5] px-3 text-sm font-medium max-[370px]:px-2 sm:px-4 sm:text-base"
              >
                <ex.icon className="max-[370px]:hidden" size={17} aria-hidden />
                {ex.label}
              </button>
            ))}
          </div>
        </div>
        <div className="min-w-0 lg:col-start-2 lg:row-span-2 lg:row-start-1">
          <OrderSimulation
            key={item.slug}
            shop={item.shop}
            segment={item.slug}
            dish={{ ...item, photo: '/marketing/' + item.photo + '.webp' }}
          >
            <ArrowCta
              href={'/comecar?plano=' + plan.slug}
              className="w-full px-2 shadow-none"
              trackLocation="demonstracao"
            >
              Criar meu cardápio grátis
            </ArrowCta>
          </OrderSimulation>
        </div>
        <div className="mt-5 max-w-md lg:mt-0 lg:self-start">
          <p className="text-text-secondary" aria-live="polite">
            {item.detail}
          </p>
          <Link
            href={'/para/' + item.slug}
            className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold underline underline-offset-4"
          >
            Recursos para {item.label.toLowerCase()} <ArrowUpRight size={16} />
          </Link>
        </div>
      </Container>
    </section>
  );
}
