import type { Metadata } from 'next';

import { Features } from '@/components/marketing/features';
import { Hero } from '@/components/marketing/hero';
import { MarketingAnalytics } from '@/components/marketing/marketing-analytics';
import { MobileCtaBar } from '@/components/marketing/mobile-cta-bar';
import { Faq, Pricing, Savings } from '@/components/marketing/pricing';
import { FinalCta } from '@/components/marketing/sections';
import { PlanSelection } from '@/components/marketing/plan-selection';
import { SiteFooter, WhatsAppFloatingButton } from '@/components/marketing/site-footer';
import { SiteHeader } from '@/components/marketing/site-header';
import {
  MARKETING_WHATSAPP_NUMBER,
  faqItems,
  marketingPlans,
  trialLabel,
} from '@/content/marketing';
import { formatPlanPrice, type SiteOffer } from '@/domain/billing/site-offer';
import { getSiteUrl } from '@/lib/storefront/urls';
import { getSiteOffer } from '@/server/queries/site-offer';

/** Salvar em Configurações expira a página na hora; isto só limita a idade dela. */
export const revalidate = 300;

const TITLE = 'Cardápio digital e pedidos sem comissão para restaurantes';

function describe(offer: SiteOffer) {
  const lowest = formatPlanPrice(Math.min(...Object.values(offer.prices)));
  return `Cardápio digital com pedidos pelo celular, Pix, entrega por bairro, mesas com QR Code e tela da cozinha. Mensalidade fixa a partir de ${lowest}, sem comissão por pedido. Teste ${trialLabel(offer)}.`;
}

export async function generateMetadata(): Promise<Metadata> {
  const description = describe(await getSiteOffer());
  return {
    metadataBase: getSiteUrl(),
    title: { absolute: `PedidoLocal | ${TITLE}` },
    description,
    alternates: {
      canonical: getSiteUrl().toString(),
    },
    openGraph: {
      type: 'website',
      locale: 'pt_BR',
      siteName: 'PedidoLocal',
      title: 'PedidoLocal: venda direto pelo seu cardápio, sem comissão por pedido',
      description,
      url: getSiteUrl().toString(),
      images: [
        {
          url: '/marketing/og-pedidolocal-2.jpg',
          width: 1200,
          height: 630,
          alt: 'PedidoLocal: venda direto pelo seu cardápio, sem comissão por pedido.',
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: 'PedidoLocal: venda direto pelo seu cardápio, sem comissão por pedido',
      description,
      images: ['/marketing/og-pedidolocal-2.jpg'],
    },
  };
}

function buildJsonLd(offer: SiteOffer) {
  const siteUrl = getSiteUrl().toString();
  return [
    {
      '@context': 'https://schema.org',
      '@type': 'Organization',
      name: 'PedidoLocal',
      url: siteUrl,
      logo: new URL('/pwa/pedidolocal-icon-v1-512.png', siteUrl).toString(),
      contactPoint: {
        '@type': 'ContactPoint',
        telephone: `+${MARKETING_WHATSAPP_NUMBER}`,
        contactType: 'sales',
        areaServed: 'BR',
        availableLanguage: 'Portuguese',
      },
    },
    {
      '@context': 'https://schema.org',
      '@type': 'SoftwareApplication',
      name: 'PedidoLocal',
      applicationCategory: 'BusinessApplication',
      operatingSystem: 'Web',
      url: siteUrl,
      description: describe(offer),
      offers: marketingPlans(offer.prices).map((plan) => ({
        '@type': 'Offer',
        name: plan.name,
        price: (plan.monthlyPriceCents / 100).toFixed(2),
        priceCurrency: 'BRL',
        category: 'subscription',
      })),
    },
    {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: faqItems(offer.trialDays).map((item) => ({
        '@type': 'Question',
        name: item.question,
        acceptedAnswer: { '@type': 'Answer', text: item.answer },
      })),
    },
  ];
}

export default async function HomePage() {
  const offer = await getSiteOffer();
  return (
    <div className="text-text-primary mk-touch flex min-h-screen flex-col bg-[#fffaf2]">
      <a
        href="#conteudo"
        className="bg-tinta text-papel sr-only z-50 rounded-lg px-4 py-3 font-semibold focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Pular para o conteúdo
      </a>
      <PlanSelection offer={offer}>
        <SiteHeader />

        <main id="conteudo" className="flex-1">
          <Hero />
          <Features />
          <Pricing />
          <Savings />
          <Faq />
          <FinalCta />
        </main>

        <SiteFooter />
        <WhatsAppFloatingButton hideOnMobile />
        <MobileCtaBar />
      </PlanSelection>
      <MarketingAnalytics />

      <script
        type="application/ld+json"
        // JSON-LD gerado a partir de conteúdo do próprio site.
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(buildJsonLd(offer)).replace(/</g, '\\u003c'),
        }}
      />
    </div>
  );
}
