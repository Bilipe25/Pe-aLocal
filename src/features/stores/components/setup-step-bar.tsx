'use client';

import { ArrowLeft, ArrowRight, ListChecks } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';

import {
  findSetupStepIndex,
  SETUP_QUERY_PARAM,
  SETUP_STEPS,
  setupAssistantHref,
  setupStepHref,
} from '@/features/stores/setup-steps';

/**
 * Barra do assistente nas telas de configuração abertas a partir dele
 * (`?setup=1`): mostra o passo atual e leva ao próximo sem voltar à lista.
 */
export function SetupStepBar({ storeId }: { storeId: string | null }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  if (!storeId || searchParams.get(SETUP_QUERY_PARAM) !== '1') return null;

  const index = findSetupStepIndex(pathname, storeId);
  if (index < 0) return null;

  const step = SETUP_STEPS[index]!;
  const nextStep = SETUP_STEPS[index + 1];

  return (
    <nav
      aria-label="Assistente de configuração"
      className="border-brand-200 bg-brand-50 mb-5 flex flex-col gap-3 rounded-xl border p-3 sm:flex-row sm:items-center sm:justify-between"
    >
      <p
        key={step.title}
        aria-live="polite"
        className="setup-current-step text-brand-800 flex items-center gap-2 text-sm font-semibold"
      >
        <ListChecks className="h-4 w-4 shrink-0" aria-hidden="true" />
        Passo {index + 1} de {SETUP_STEPS.length}: {step.title}
      </p>
      <div className="flex flex-wrap gap-2">
        <Link
          href={setupAssistantHref(storeId)}
          className="text-brand-800 hover:bg-brand-100 inline-flex min-h-11 items-center gap-1 rounded-md px-3 text-sm font-medium"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Todos os passos
        </Link>
        {nextStep ? (
          <Link
            href={setupStepHref(nextStep, storeId)}
            className="bg-brand-600 hover:bg-brand-700 inline-flex min-h-11 items-center gap-1 rounded-md px-3 text-sm font-semibold text-white"
          >
            Próximo · {nextStep.title} <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        ) : null}
      </div>
    </nav>
  );
}
