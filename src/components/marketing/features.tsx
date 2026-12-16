'use client';
import { useSelection } from './plan-selection';
import { Smartphone, Store, CircleCheck } from 'lucide-react';
import { useState } from 'react';
import { Container, ArrowCta } from './primitives';
import { DemoLink } from './hero';
import { trackMarketingEvent } from '@/lib/marketing/analytics';

export function Features() {
  const { plan } = useSelection();
  const [merchant, setMerchant] = useState(false);
  return (
    <section id="como-funciona" aria-labelledby="demo-title" className="scroll-mt-20 bg-[#f4e9d8]">
      <Container className="grid max-w-7xl items-center py-9 lg:grid-cols-2 lg:gap-16 lg:py-16">
        <div>
          <h2
            id="demo-title"
            className="font-display text-[2.125rem] leading-tight font-bold tracking-tight sm:text-5xl"
          >
            Do link ao balcão.
          </h2>
          <p className="text-text-secondary mt-3 max-w-md lg:text-xl" aria-live="polite">
            {merchant
              ? 'O pedido chega no painel com os itens, o valor e a forma de entrega.'
              : 'Seu cliente escolhe os itens e pede pelo link, sem baixar aplicativo.'}
          </p>
          <div
            role="group"
            aria-label="Escolha a visão do pedido"
            className="mt-4 flex gap-6 border-b border-[#cbbca7] text-[15px] font-semibold"
          >
            {[Smartphone, Store].map((Icon, i) => (
              <button
                key={i}
                type="button"
                aria-pressed={merchant === Boolean(i)}
                onClick={() => {
                  setMerchant(Boolean(i));
                  trackMarketingEvent('demo_view', { view: i ? 'loja' : 'cliente' });
                }}
                className="aria-pressed:border-brand-600 aria-pressed:text-brand-700 flex min-h-13 cursor-pointer items-center gap-1.5 border-b-[3px] border-transparent"
              >
                <Icon size={18} aria-hidden />
                {i ? 'Sua loja' : 'Seu cliente'}
              </button>
            ))}
          </div>
          <p className="text-text-secondary mt-8 hidden max-w-md text-lg lg:block">
            Cadastre seus produtos, escolha as cores da loja e compartilhe o link no Instagram ou
            WhatsApp. Você controla as entregas por bairro e as retiradas no balcão.
          </p>
        </div>
        <div className="mt-5 flex h-[400px] items-start justify-center overflow-hidden rounded-2xl bg-[#e9d6b9] px-3 pt-6 lg:row-span-2 lg:mt-0 lg:h-[475px]">
          {merchant ? (
            <div className="w-full max-w-sm">
              <div className="bg-papel rounded-xl px-4 py-6 sm:px-6">
                <div className="flex items-center justify-between font-semibold">
                  <span className="flex items-center gap-1 text-[#296044]">
                    <CircleCheck size={17} />
                    Novo pedido
                  </span>
                  <span className="font-mono">#0042</span>
                </div>
                <p className="text-text-secondary mt-2 text-sm">Burger do Zé · Retirada</p>
                <div className="border-border my-5 border-y border-dashed py-5">
                  <b>2 × X-Burguer Clássico</b>
                  <p className="text-text-secondary mt-2 text-sm">
                    Sem cebola nos dois, por favor.
                  </p>
                </div>
                <p className="flex justify-between font-bold">
                  Total <span className="font-mono">R$ 49,80</span>
                </p>
                <p className="mt-4 text-sm">Pagamento na retirada</p>
              </div>
              <p className="mt-4 text-center text-sm">Simulação de um pedido</p>
            </div>
          ) : (
            // eslint-disable-next-line @next/next/no-img-element -- prévia estática do cardápio
            <img
              width="390"
              height="844"
              src="/marketing/loja-demo-celular@2x.webp"
              loading="lazy"
              alt="Cardápio do Burger do Zé com busca, categorias e destaques"
              className="border-tinta w-full max-w-[294px] rounded-[2rem] border-[6px] lg:max-w-[340px]"
            />
          )}
        </div>
        <div className="mt-3 lg:flex lg:flex-wrap lg:gap-6">
          <DemoLink location="demonstracao" />
          <ArrowCta
            href={'/comecar?plano=' + plan.slug}
            className="w-full shadow-none lg:order-first lg:w-auto"
            trackLocation="demonstracao"
          >
            Testar grátis por 30 dias
          </ArrowCta>
        </div>
      </Container>
    </section>
  );
}
