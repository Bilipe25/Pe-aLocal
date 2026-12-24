'use client';
import Link from 'next/link';
import { DEMO_STORE_PATH } from '@/content/marketing';
import { formatPlanPrice, formatTrialDays } from '@/domain/billing/site-offer';
import { ArrowCta } from './primitives';
import { useSelection } from './plan-selection';
export function FinalCta() {
  const { plan, trialDays } = useSelection();
  return (
    <section aria-labelledby="cta-final-title" className="px-5 py-10 sm:px-6 sm:py-16">
      <div className="bg-tinta text-papel relative mx-auto max-w-6xl overflow-hidden rounded-2xl px-6 py-16 text-center sm:px-12 sm:py-20">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(50%_60%_at_50%_0%,rgb(217_72_15/0.35),transparent_70%)]"
        />
        <div className="relative">
          <h2
            id="cta-final-title"
            className="font-display mx-auto max-w-3xl text-4xl leading-[1.05] font-bold tracking-[-0.02em] text-balance sm:text-5xl"
          >
            Vamos colocar seu cardápio no ar?
          </h2>
          <p className="text-papel/75 mx-auto mt-5 max-w-xl text-lg leading-8">
            Confirme seu e-mail para testar o {plan.name} por {formatTrialDays(trialDays)}, sem
            cartão. Depois, {formatPlanPrice(plan.monthlyPriceCents)}/mês se quiser continuar.
          </p>
          <div className="mt-9 flex flex-col justify-center gap-3 sm:flex-row">
            <ArrowCta href={`/comecar?plano=${plan.slug}`} trackLocation="cta_final">
              Testar o {plan.name} grátis
            </ArrowCta>
            <Link
              href={DEMO_STORE_PATH}
              data-track="demo_click"
              data-track-location="cta_final"
              className="text-papel inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-white/25 px-6 py-3 text-base font-semibold transition-colors hover:border-white/40 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white"
            >
              Ver uma loja funcionando
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
