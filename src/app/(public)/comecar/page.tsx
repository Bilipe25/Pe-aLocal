import type { Metadata } from 'next';

import { SignupForm } from '@/components/marketing/signup-form';
import { MarketingAnalytics } from '@/components/marketing/marketing-analytics';
import { Container } from '@/components/marketing/primitives';
import { SiteFooter } from '@/components/marketing/site-footer';
import { SiteHeader } from '@/components/marketing/site-header';
import {
  WHATSAPP_DEFAULT_MESSAGE,
  findMarketingPlan,
  marketingPlans,
  trialLabel,
  whatsappLink,
} from '@/content/marketing';
import { STARTER_SEGMENTS, type StarterSegment } from '@/content/starter-menus';
import { getSiteUrl } from '@/lib/storefront/urls';
import { getSiteOffer } from '@/server/queries/site-offer';

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: 'Começar meu teste grátis',
    description: `Coloque seu cardápio digital no ar com ${trialLabel(await getSiteOffer())}, sem cartão e sem comissão por pedido.`,
    alternates: { canonical: new URL('/comecar', getSiteUrl()).toString() },
  };
}

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function firstValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function StartPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const offer = await getSiteOffer();
  const plan = findMarketingPlan(firstValue(params.plano), offer.prices);
  const segmentParam = firstValue(params.segmento);
  const segment = STARTER_SEGMENTS.includes(segmentParam as StarterSegment)
    ? (segmentParam as StarterSegment)
    : undefined;

  return (
    <div className="mk-touch text-text-primary min-h-screen bg-[#fffaf2]">
      <SiteHeader signup />
      <main id="conteudo">
        <Container className="max-w-xl py-6 sm:py-10">
          <SignupForm
            plans={marketingPlans(offer.prices)}
            trialDays={offer.trialDays}
            defaultPlan={plan.slug}
            defaultSegment={segment}
            key={plan.slug}
          />
          <a
            className="mt-3 flex min-h-11 items-center justify-center text-sm font-semibold underline underline-offset-4"
            href={whatsappLink(WHATSAPP_DEFAULT_MESSAGE)}
            data-track="whatsapp_click"
            data-track-location="cadastro"
          >
            Preciso de ajuda no WhatsApp
          </a>
        </Container>
      </main>
      <SiteFooter />
      <MarketingAnalytics />
    </div>
  );
}
