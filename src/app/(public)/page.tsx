import type { Metadata } from 'next';

import { Features } from '@/components/marketing/features';
import { Hero } from '@/components/marketing/hero';
import { MarketingAnalytics } from '@/components/marketing/marketing-analytics';
import { MobileCtaBar } from '@/components/marketing/mobile-cta-bar';
import { Faq, Pricing, Savings } from '@/components/marketing/pricing';
import {
  Comparison,
  FinalCta,
  HowItWorks,
  Problem,
  Segments,
  Support,
  TrustStrip,
} from '@/components/marketing/sections';
import { SiteFooter, WhatsAppFloatingButton } from '@/components/marketing/site-footer';
import { SiteHeader } from '@/components/marketing/site-header';
import { FAQ_ITEMS, MARKETING_PLANS, MARKETING_WHATSAPP_NUMBER } from '@/content/marketing';
import { getSiteUrl } from '@/lib/storefront/urls';

const TITLE = 'Cardápio digital e pedidos sem comissão para restaurantes';
const DESCRIPTION =
  'Cardápio digital com pedidos pelo celular, Pix, entrega por bairro, mesas com QR Code e tela da cozinha. Mensalidade fixa a partir de R$ 30, sem comissão por pedido. Teste 1 mês grátis.';

export const metadata: Metadata = {
  metadataBase: getSiteUrl(),
  title: { absolute: `PedidoLocal | ${TITLE}` },
  description: DESCRIPTION,
  alternates: {
    canonical: getSiteUrl().toString(),
  },
  openGraph: {
    type: 'website',
    locale: 'pt_BR',
    siteName: 'PedidoLocal',
    title: 'PedidoLocal: venda direto pelo seu cardápio, sem comissão por pedido',
    description: DESCRIPTION,
    url: getSiteUrl().toString(),
    images: [
      {
        url: '/marketing/og-pedidolocal.jpg',
        width: 1200,
        height: 630,
        alt: 'PedidoLocal: venda direto pelo seu cardápio, sem comissão por pedido.',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'PedidoLocal: venda direto pelo seu cardápio, sem comissão por pedido',
    description: DESCRIPTION,
    images: ['/marketing/og-pedidolocal.jpg'],
  },
};

function buildJsonLd() {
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
      description: DESCRIPTION,
      offers: MARKETING_PLANS.map((plan) => ({
        '@type': 'Offer',
        name: plan.name,
        price: plan.monthlyPrice.toFixed(2),
        priceCurrency: 'BRL',
        category: 'subscription',
      })),
    },
    {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: FAQ_ITEMS.map((item) => ({
        '@type': 'Question',
        name: item.question,
        acceptedAnswer: { '@type': 'Answer', text: item.answer },
      })),
    },
  ];
}

export default function HomePage() {
  return (
    <div className="bg-papel text-text-primary flex min-h-screen flex-col">
      <a
        href="#conteudo"
        className="bg-tinta text-papel sr-only z-50 rounded-lg px-4 py-3 font-semibold focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Pular para o conteúdo
      </a>
      <SiteHeader />

      <main id="conteudo" className="flex-1">
        <Hero />
        <TrustStrip />
        <Problem />
        <HowItWorks />
        <Features />
        <Savings />
        <Comparison />
        <Segments />
        <Pricing />
        <Support />
        <Faq />
        <FinalCta />
      </main>

      <SiteFooter />
      <WhatsAppFloatingButton hideOnMobile />
      <MobileCtaBar />
      <MarketingAnalytics />

      <script
        type="application/ld+json"
        // JSON-LD gerado a partir de conteúdo estático do próprio site.
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(buildJsonLd()).replace(/</g, '\\u003c'),
        }}
      />
    </div>
  );
}
