'use client';
import { MERCHANT_BRAND_NAME } from '@/lib/brand/merchant-brand';
import { useInteractive } from '@/components/shared/use-interactive';
import { Check, Plus } from 'lucide-react';
import Link from 'next/link';
import { faqItems, whatsappLink, WHATSAPP_DEFAULT_MESSAGE } from '@/content/marketing';
import { formatPlanPrice, formatTrialDays } from '@/domain/billing/site-offer';
import { useSelection } from './plan-selection';
import { Container, SectionHeading } from './primitives';
import { trackMarketingEvent } from '@/lib/marketing/analytics';
import { SavingsCalculator } from './savings-calculator';

export function Pricing() {
  const interactive = useInteractive();
  const { plan, plans, trialDays, select } = useSelection();
  return (
    <section id="precos" className="scroll-mt-20 py-10 lg:py-16" aria-labelledby="precos-title">
      <Container className="max-w-6xl">
        <SectionHeading
          id="precos-title"
          title="Qual plano combina com a sua loja?"
          description={`Teste o plano escolhido por ${formatTrialDays(trialDays)}. Você só paga se decidir continuar.`}
        />
        <fieldset disabled={!interactive} className="mt-6 grid gap-2 lg:grid-cols-3 lg:gap-5">
          <legend className="sr-only">Escolha seu plano</legend>
          {plans.map((p) => (
            <label
              key={p.slug}
              className="border-border bg-surface has-checked:border-brand-600 has-checked:ring-brand-600 flex cursor-pointer items-start gap-3 rounded-xl border p-4 has-checked:bg-[#fcf0df] has-checked:ring-1 has-focus-visible:outline-2 has-focus-visible:outline-offset-4 lg:p-6"
            >
              <input
                type="radio"
                name="plano"
                value={p.slug}
                checked={p.slug === plan.slug}
                onChange={() => {
                  select(p.slug);
                  trackMarketingEvent('plan_selected', { plan: p.slug });
                }}
                className="accent-brand-600 mt-1 size-5 shrink-0"
              />
              <span className="flex-1">
                <span className="flex flex-wrap items-center justify-between gap-x-2">
                  <strong className="font-display text-xl lg:text-2xl">{p.name}</strong>
                  <span>
                    <b className="font-mono text-lg">{formatPlanPrice(p.monthlyPriceCents)}</b>
                    <span className="text-sm">/mês</span>
                  </span>
                </span>
                <span className="text-text-secondary mt-1 block text-sm leading-5">
                  {p.audience}
                </span>
              </span>
            </label>
          ))}
        </fieldset>
        <details id="recursos" className="scroll-mt-24">
          <summary className="cursor-pointer list-none py-4 text-center text-sm font-semibold underline underline-offset-4">
            Comparar todos os recursos
          </summary>
          <div className="mb-6 grid gap-6 lg:grid-cols-3">
            {plans.map((p) => (
              <div key={p.slug}>
                <h3 className="font-display text-xl font-bold">{p.name}</h3>
                <p className="my-2 text-sm font-semibold">
                  {p.includesLabel ?? 'Incluído no plano'}
                </p>
                <ul className="space-y-2">
                  {p.features.map((f) => (
                    <li key={f} className="flex gap-2 text-sm">
                      <Check className="text-erva size-4 shrink-0" aria-hidden />
                      {f}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </details>
        <div className="mx-auto max-w-lg text-center">
          <Link
            href={'/comecar?plano=' + plan.slug}
            data-track="plan_click"
            data-track-location="precos"
            data-track-plan={plan.slug}
            className="bg-brand-600 hover:bg-brand-700 flex min-h-13 items-center justify-center rounded-xl font-semibold text-white"
          >
            Testar o {plan.name} grátis →
          </Link>
          <p className="mt-3 text-sm" aria-live="polite">
            Sem cartão. Depois, {formatPlanPrice(plan.monthlyPriceCents)}/mês.
          </p>
          <p className="text-text-secondary mt-5 text-sm">
            No Pix automático, o Mercado Pago cobra uma taxa. O {MERCHANT_BRAND_NAME} não cobra
            comissão.
          </p>
        </div>
      </Container>
    </section>
  );
}
export function Savings() {
  return (
    <section
      id="economia"
      aria-labelledby="economia-title"
      className="bg-surface-secondary scroll-mt-20 py-10 sm:py-16"
    >
      <Container>
        <SectionHeading
          id="economia-title"
          eyebrow="Calculadora"
          title="Quanto fica com você no fim do mês?"
          description="Simule apenas os pedidos que você espera receber pelo seu link."
        />
        <div className="mk-reveal mt-6">
          <SavingsCalculator />
        </div>
      </Container>
    </section>
  );
}

export function Faq() {
  const { trialDays } = useSelection();
  return (
    <section id="duvidas" aria-labelledby="duvidas-title" className="scroll-mt-20 py-10 sm:py-16">
      <Container className="grid gap-6 lg:grid-cols-[0.8fr_1.2fr]">
        <SectionHeading
          id="duvidas-title"
          eyebrow="Dúvidas"
          title="Perguntas que todo dono de restaurante faz."
          description={
            <a
              className="text-brand-700 inline-flex min-h-11 items-center font-semibold underline underline-offset-4"
              href={whatsappLink(WHATSAPP_DEFAULT_MESSAGE)}
              data-track="whatsapp_click"
              data-track-location="duvidas"
            >
              Falar com a gente no WhatsApp
            </a>
          }
        />
        <div className="mk-reveal divide-border border-border bg-surface divide-y rounded-2xl border">
          {faqItems(trialDays).map((item) => (
            <details key={item.question} className="mk-faq group">
              <summary className="hover:bg-surface-secondary/60 flex min-h-14 cursor-pointer items-center justify-between gap-4 px-5 py-4 font-semibold transition-colors focus-visible:outline-offset-[-2px]">
                {item.question}
                <Plus
                  className="mk-faq-icon text-brand-600 h-5 w-5 shrink-0 transition-transform motion-reduce:transition-none"
                  aria-hidden="true"
                />
              </summary>
              <p className="text-text-secondary px-5 pb-5 leading-7">{item.answer}</p>
            </details>
          ))}
        </div>
      </Container>
    </section>
  );
}
