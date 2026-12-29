import type { Metadata } from 'next';
import { Check } from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import { MERCHANT_BRAND_NAME } from '@/lib/brand/merchant-brand';
import { DemoLink } from '@/components/marketing/hero';
import { MarketingAnalytics } from '@/components/marketing/marketing-analytics';
import { PlanSelection } from '@/components/marketing/plan-selection';
import { ArrowCta, Container, SectionHeading } from '@/components/marketing/primitives';
import { FinalCta } from '@/components/marketing/sections';
import { SiteFooter } from '@/components/marketing/site-footer';
import { SiteHeader } from '@/components/marketing/site-header';
import { faqItems, findMarketingPlan, trialLabel } from '@/content/marketing';
import { MARKETING_SEGMENTS, findMarketingSegment } from '@/content/segments';
import { formatPlanPrice, formatTrialDays } from '@/domain/billing/site-offer';
import { getSiteUrl } from '@/lib/storefront/urls';
import { getSiteOffer } from '@/server/queries/site-offer';

type Params = Promise<{ segmento: string }>;

export const dynamicParams = false;
/** Salvar em Configurações expira a página na hora; isto só limita a idade dela. */
export const revalidate = 300;

export function generateStaticParams() {
  return MARKETING_SEGMENTS.map((segment) => ({ segmento: segment.slug }));
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const segment = findMarketingSegment((await params).segmento);
  if (!segment) return {};
  const description = segment.description.replace('{teste}', trialLabel(await getSiteOffer()));
  const url = new URL(`/para/${segment.slug}`, getSiteUrl()).toString();
  return {
    // Sem metadataBase, a imagem relativa abaixo sai com localhost no compartilhamento.
    metadataBase: getSiteUrl(),
    title: segment.title,
    description,
    alternates: { canonical: url },
    openGraph: {
      type: 'website',
      locale: 'pt_BR',
      siteName: MERCHANT_BRAND_NAME,
      title: segment.title,
      description,
      url,
      images: [{ url: '/marketing/og-pratoca-1.jpg', width: 1200, height: 630 }],
    },
  };
}

export default async function SegmentPage({ params }: { params: Params }) {
  const segment = findMarketingSegment((await params).segmento);
  if (!segment) notFound();

  const offer = await getSiteOffer();
  const plan = findMarketingPlan(segment.recommendedPlan, offer.prices);
  // Dúvidas do segmento primeiro, depois as gerais sobre preço e teste grátis.
  const faq = [...segment.faq, ...faqItems(offer.trialDays).slice(0, 2)];
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faq.map((item) => ({
      '@type': 'Question',
      name: item.question,
      acceptedAnswer: { '@type': 'Answer', text: item.answer },
    })),
  };

  return (
    <div className="text-text-primary flex min-h-screen flex-col bg-[#fffaf2]">
      <PlanSelection offer={offer} initialPlan={plan.slug}>
        <SiteHeader />
        <main id="conteudo" className="flex-1">
          <section aria-labelledby="segmento-titulo">
            <Container className="py-12 sm:py-20">
              <p className="text-brand-600 text-sm font-semibold">
                {MERCHANT_BRAND_NAME} para {segment.plural}
              </p>
              <h1
                id="segmento-titulo"
                className="font-display mt-3 max-w-3xl text-[2.5rem] leading-[1.05] font-bold tracking-[-0.02em] text-balance sm:text-6xl"
              >
                {segment.title}
              </h1>
              <p className="text-text-secondary mt-5 max-w-2xl text-lg leading-8 text-pretty">
                {segment.intro}
              </p>
              <div className="mt-8 flex flex-col gap-3 sm:flex-row">
                <ArrowCta
                  href={`/comecar?plano=${plan.slug}&segmento=${segment.slug}`}
                  trackLocation={`segmento_${segment.slug}`}
                >
                  Começar meu teste grátis
                </ArrowCta>
                <DemoLink location={`segmento_${segment.slug}`} />
              </div>
              <p className="text-text-secondary mt-4 text-sm">
                {trialLabel(offer)} · sem cartão · sem comissão por pedido
              </p>
            </Container>
          </section>

          <section aria-labelledby="segmento-recursos" className="bg-[#f4e9d8]">
            <Container className="py-14 sm:py-20">
              <SectionHeading
                id="segmento-recursos"
                eyebrow="Feito para a sua rotina"
                title={`O que ${segment.plural} usam no dia a dia`}
              />
              <ul className="mt-10 grid gap-4 sm:grid-cols-2">
                {segment.highlights.map((item) => {
                  const itemPlan = findMarketingPlan(item.plan, offer.prices);
                  return (
                    <li
                      key={item.title}
                      className="border-border bg-surface rounded-2xl border p-6"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <h3 className="text-lg font-semibold">{item.title}</h3>
                        <span className="bg-brand-50 text-brand-700 shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold">
                          {item.plan === 'essencial'
                            ? 'Todos os planos'
                            : `A partir do ${itemPlan.name}`}
                        </span>
                      </div>
                      <p className="text-text-secondary mt-2 leading-7">{item.text}</p>
                    </li>
                  );
                })}
              </ul>
            </Container>
          </section>

          <section aria-labelledby="segmento-plano">
            <Container className="py-14 sm:py-20">
              <SectionHeading
                id="segmento-plano"
                eyebrow="Plano sugerido"
                title={`${plan.name}: ${formatPlanPrice(plan.monthlyPriceCents)} por mês`}
                description={`${plan.audience} Teste por ${formatTrialDays(offer.trialDays)} sem pagar e troque de plano quando quiser.`}
              />
              <ul className="mt-6 grid gap-2 sm:grid-cols-2">
                {plan.features.map((feature) => (
                  <li key={feature} className="flex items-start gap-2">
                    <Check className="text-brand-600 mt-1 h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{feature}</span>
                  </li>
                ))}
              </ul>
              <Link
                href="/#precos"
                className="text-brand-700 mt-6 inline-flex min-h-11 items-center font-semibold underline underline-offset-4"
              >
                Comparar todos os planos
              </Link>
            </Container>
          </section>

          <section aria-labelledby="segmento-duvidas" className="border-border border-t">
            <Container className="py-14 sm:py-20">
              <SectionHeading id="segmento-duvidas" title="Dúvidas frequentes" />
              <div className="mt-8 max-w-3xl divide-y divide-[var(--color-border)]">
                {faq.map((item) => (
                  <details key={item.question} className="group py-4">
                    <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-4 font-semibold">
                      {item.question}
                      <span
                        aria-hidden="true"
                        className="text-brand-600 transition-transform group-open:rotate-45"
                      >
                        +
                      </span>
                    </summary>
                    <p className="text-text-secondary mt-2 leading-7">{item.answer}</p>
                  </details>
                ))}
              </div>
            </Container>
          </section>

          <FinalCta />
        </main>
        <SiteFooter />
      </PlanSelection>
      <MarketingAnalytics />
      <script
        type="application/ld+json"
        // JSON-LD gerado a partir de conteúdo do próprio site.
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }}
      />
    </div>
  );
}
