import { Check, Plus } from 'lucide-react';
import Link from 'next/link';

import { FAQ_ITEMS, MARKETING_PLANS, TRIAL_LABEL, formatBRL } from '@/content/marketing';

import { Container, SectionHeading } from './primitives';
import { SavingsCalculator } from './savings-calculator';

export function Savings() {
  return (
    <section
      id="economia"
      aria-labelledby="economia-title"
      className="bg-surface-secondary scroll-mt-20 py-20 sm:py-24"
    >
      <Container>
        <SectionHeading
          id="economia-title"
          eyebrow="Calculadora"
          title="Quanto fica com você no fim do mês?"
          description="Arraste e veja quanto a comissão leva hoje e quanto sobraria vendendo pelo seu próprio canal."
        />
        <div className="mk-reveal mt-12">
          <SavingsCalculator />
        </div>
      </Container>
    </section>
  );
}

export function Pricing() {
  return (
    <section id="precos" aria-labelledby="precos-title" className="scroll-mt-20 py-20 sm:py-24">
      <Container>
        <SectionHeading
          id="precos-title"
          align="center"
          eyebrow="Preços"
          title="Preço fixo. Pedidos ilimitados. Zero comissão."
          description={`Todos os planos começam com ${TRIAL_LABEL.toLowerCase()}, sem cartão. Troque de plano quando quiser.`}
        />

        <ul className="mt-14 grid items-stretch gap-5 lg:grid-cols-3">
          {MARKETING_PLANS.map((plan) => (
            <li
              key={plan.key}
              className={`mk-reveal relative flex flex-col rounded-3xl p-7 ${
                plan.highlight
                  ? 'bg-tinta text-papel shadow-[0_30px_60px_-25px_rgb(36_28_21/0.6)] lg:-my-3 lg:py-10'
                  : 'border-border bg-surface border'
              }`}
            >
              {plan.highlight ? (
                <span className="bg-brand-600 absolute -top-3.5 left-7 rounded-full px-3 py-1 text-xs font-bold text-white">
                  Mais escolhido
                </span>
              ) : null}

              <h3 className="font-display text-2xl font-bold">{plan.name}</h3>
              <p
                className={`mt-1 text-sm lg:min-h-10 ${plan.highlight ? 'text-papel/70' : 'text-text-secondary'}`}
              >
                {plan.audience}
              </p>

              <p className="mt-6 flex items-baseline gap-1">
                <span className="font-mono text-5xl font-bold tracking-tight">
                  {formatBRL(plan.monthlyPrice, { cents: false })}
                </span>
                <span className={plan.highlight ? 'text-papel/70' : 'text-text-secondary'}>
                  /mês
                </span>
              </p>
              <p
                className={`mt-1 text-sm ${plan.highlight ? 'text-brand-300' : 'text-erva'} font-semibold`}
              >
                {TRIAL_LABEL} para testar
              </p>

              <Link
                href={`/comecar?plano=${plan.slug}`}
                data-track="plan_click"
                data-track-location="precos"
                data-track-plan={plan.slug}
                className={`mt-7 inline-flex min-h-12 items-center justify-center rounded-xl px-5 font-semibold transition-colors ${
                  plan.highlight
                    ? 'bg-brand-600 hover:bg-brand-700 text-white'
                    : 'border-border hover:bg-surface-secondary border'
                }`}
              >
                Começar com o {plan.name}
              </Link>

              {plan.includesLabel ? (
                <p
                  className={`mt-7 flex items-center gap-2 text-sm font-semibold ${plan.highlight ? 'text-papel' : 'text-text-primary'}`}
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  {plan.includesLabel}
                </p>
              ) : (
                <p className="text-text-primary mt-7 text-sm font-semibold">Inclui:</p>
              )}
              <ul className="mt-3 space-y-2.5 text-sm">
                {plan.features.map((feature) => (
                  <li key={feature} className="flex items-start gap-2.5">
                    <Check
                      className={`mt-0.5 h-4 w-4 shrink-0 ${plan.highlight ? 'text-[#8fd3a8]' : 'text-erva'}`}
                      aria-hidden="true"
                      strokeWidth={2.5}
                    />
                    <span className={plan.highlight ? 'text-papel/90' : 'text-text-secondary'}>
                      {feature}
                    </span>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>

        <ul className="text-text-secondary mt-12 flex flex-wrap justify-center gap-x-8 gap-y-3 text-sm font-medium">
          {[
            'Sem comissão por pedido',
            'Pedidos ilimitados',
            'Sem cartão para testar',
            'Suporte pelo WhatsApp',
          ].map((item) => (
            <li key={item} className="flex items-center gap-2">
              <Check className="text-erva h-4 w-4" aria-hidden="true" strokeWidth={2.5} />
              {item}
            </li>
          ))}
        </ul>
        <p className="text-text-muted mx-auto mt-4 max-w-2xl text-center text-xs leading-5">
          No Pix automático, o Mercado Pago cobra a taxa dele diretamente da sua conta, sem
          acréscimo do PedidoLocal. No Pix na sua chave, não há taxa.
        </p>
      </Container>
    </section>
  );
}

export function Faq() {
  return (
    <section
      id="duvidas"
      aria-labelledby="duvidas-title"
      className="bg-surface-secondary scroll-mt-20 py-20 sm:py-24"
    >
      <Container className="grid gap-12 lg:grid-cols-[0.8fr_1.2fr]">
        <SectionHeading
          id="duvidas-title"
          eyebrow="Dúvidas"
          title="Perguntas que todo dono de restaurante faz."
          description="Não achou a sua? Chama a gente no WhatsApp."
        />
        <div className="mk-reveal divide-border border-border bg-surface divide-y rounded-2xl border">
          {FAQ_ITEMS.map((item) => (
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
