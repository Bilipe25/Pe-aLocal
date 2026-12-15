import { Check } from 'lucide-react';
import type { Metadata } from 'next';

import { LeadForm } from '@/components/marketing/lead-form';
import { MarketingAnalytics } from '@/components/marketing/marketing-analytics';
import { Container } from '@/components/marketing/primitives';
import { SiteFooter, WhatsAppFloatingButton } from '@/components/marketing/site-footer';
import { SiteHeader } from '@/components/marketing/site-header';
import {
  MARKETING_WHATSAPP_DISPLAY,
  TRIAL_LABEL,
  findMarketingPlan,
  formatBRL,
} from '@/content/marketing';
import { getSiteUrl } from '@/lib/storefront/urls';

export const metadata: Metadata = {
  title: 'Quero minha loja',
  description: `Coloque seu cardápio digital no ar com ${TRIAL_LABEL.toLowerCase()}, sem cartão e sem comissão por pedido.`,
  alternates: { canonical: new URL('/comecar', getSiteUrl()).toString() },
};

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function firstValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function StartPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const plan = findMarketingPlan(firstValue(params.plano)) ?? findMarketingPlan('profissional')!;
  const savingsRaw = Number(firstValue(params.economia));
  const monthlySavings =
    Number.isFinite(savingsRaw) && savingsRaw > 0 && savingsRaw < 1_000_000 ? savingsRaw : null;

  return (
    <div className="bg-papel text-text-primary flex min-h-screen flex-col">
      <SiteHeader />
      <main id="conteudo" className="mk-hero-glow flex-1">
        <Container className="grid gap-12 py-12 sm:py-16 lg:grid-cols-[0.9fr_1.1fr] lg:gap-16 lg:py-20">
          <div>
            <p className="text-brand-600 text-sm font-semibold">Quero minha loja</p>
            <h1 className="font-display mt-3 text-4xl leading-[1.05] font-bold tracking-[-0.02em] text-balance sm:text-5xl">
              Sua loja no ar, com {TRIAL_LABEL.toLowerCase()}.
            </h1>
            <p className="text-text-secondary mt-5 text-lg leading-8">
              Conte um pouco sobre o seu negócio. A conversa continua no WhatsApp com a gente, e
              você recebe o acesso para montar o cardápio.
            </p>

            {monthlySavings ? (
              <div className="bg-success-light text-success mt-6 rounded-2xl p-4">
                <p className="text-sm font-semibold">Pela sua simulação, você pode economizar</p>
                <p className="mt-1 font-mono text-2xl font-bold">
                  {formatBRL(monthlySavings, { cents: false })}/mês
                </p>
              </div>
            ) : null}

            <ul className="mt-8 space-y-3">
              {[
                `${TRIAL_LABEL}, sem cartão de crédito`,
                'Sem comissão por pedido, em nenhum plano',
                'Ajuda para montar cardápio, entrega e Pix',
                `Atendimento pelo WhatsApp ${MARKETING_WHATSAPP_DISPLAY}`,
              ].map((item) => (
                <li key={item} className="flex items-start gap-3">
                  <Check
                    className="text-erva mt-1 h-4 w-4 shrink-0"
                    aria-hidden="true"
                    strokeWidth={2.5}
                  />
                  {item}
                </li>
              ))}
            </ul>
          </div>

          <div className="border-border bg-surface rounded-3xl border p-6 shadow-lg sm:p-8">
            <LeadForm defaultPlan={plan.slug} monthlySavings={monthlySavings} />
          </div>
        </Container>
      </main>
      <SiteFooter />
      <WhatsAppFloatingButton />
      <MarketingAnalytics />
    </div>
  );
}
