'use client';
import Link from 'next/link';
import { useEffect, useRef } from 'react';
import { ArrowRight, Check, ChevronRight, Circle, Store } from 'lucide-react';
import { setupAssistantHref, type buildSetupSteps } from '@/features/stores/setup-steps';
import { trackMarketingEvent } from '@/lib/marketing/analytics';

type WelcomeProps = {
  firstName?: string;
  storeId: string;
  name: string;
  firstVisit: boolean;
  setup: ReturnType<typeof buildSetupSteps>;
  categories: number;
  products: number;
};

export function StoreWelcome({
  storeId,
  name,
  firstVisit,
  firstName,
  setup,
  categories,
  products,
}: WelcomeProps) {
  const seen = useRef(false);
  useEffect(() => {
    if (!firstVisit || seen.current) return;
    seen.current = true;
    trackMarketingEvent('trial_welcome');
  }, [firstVisit]);
  const assistant = setupAssistantHref(storeId);
  const catalog = setup.steps.find((step) => step.key === 'catalog')!;
  const steps = setup.steps.filter((step) => !step.optional);
  const { completed, total } = setup;
  const percent = total ? Math.round((completed / total) * 100) : 100;
  const next = !catalog.done ? catalog : steps.find((step) => !step.done);
  const addCategory = next === catalog && categories === 0,
    addProduct = next === catalog && !addCategory && products === 0;
  const href = addCategory
    ? '/dashboard/catalog/categories/new'
    : addProduct
      ? '/dashboard/catalog/products/new'
      : (next?.href ?? assistant);
  const label = addCategory
    ? 'Criar primeira categoria'
    : addProduct
      ? 'Cadastrar primeiro produto'
      : (next?.title ?? 'Ver minha configuração');
  return (
    <section className="mb-6 rounded-2xl bg-[#f6ebd9] p-4 sm:p-7" aria-labelledby="welcome-title">
      <div className="grid gap-5 lg:grid-cols-2 lg:gap-10">
        <div className="min-w-0 self-center">
          <div className="text-text-secondary flex items-center gap-2 text-sm font-semibold">
            <Store size={18} className="shrink-0" aria-hidden />
            <span className="min-w-0 break-words">{name}</span>
          </div>
          <h1
            id="welcome-title"
            className="font-display mt-3 text-3xl leading-tight font-semibold tracking-[-0.015em] break-words sm:text-4xl"
          >
            {firstVisit
              ? firstName
                ? firstName + ', sua loja foi criada!'
                : 'Sua loja foi criada!'
              : next
                ? 'Vamos preparar a loja?'
                : 'Tudo pronto para começar!'}
          </h1>
          <p className="text-text-secondary mt-2">
            {addCategory
              ? 'Agrupe seus produtos por categoria. Comece com algo simples, como “Lanches” ou “Pratos do dia”.'
              : addProduct
                ? 'Já temos uma categoria. Agora dê nome e preço ao primeiro produto.'
                : (next?.description ?? 'Confira seu cardápio antes de divulgar o link.')}
          </p>
          <div className="mt-5 flex justify-between text-sm font-semibold">
            <span>
              {completed} de {total} etapas essenciais
            </span>
            <span>{percent}%</span>
          </div>
          <div
            className="mt-2 flex gap-1"
            role="progressbar"
            aria-label="Etapas essenciais de abertura"
            aria-valuemin={0}
            aria-valuemax={total}
            aria-valuenow={completed}
          >
            {/* Cada segmento é a etapa da lista ao lado: pinta as feitas, não as primeiras N. */}
            {steps.map((step) => (
              <span
                key={step.key}
                className={
                  'h-2 flex-1 rounded-full ' + (step.done ? 'bg-[#306445]' : 'bg-[#d7c7b0]')
                }
              />
            ))}
          </div>
          <Link
            href={href}
            onClick={() => trackMarketingEvent('setup_step', { step: next?.key ?? 'overview' })}
            className="bg-brand-600 hover:bg-brand-700 mt-5 flex min-h-12 items-center justify-center gap-2 rounded-xl px-4 py-3 text-center font-semibold text-white"
          >
            {label}
            <ArrowRight size={18} className="shrink-0" aria-hidden />
          </Link>
          {firstVisit && products > 0 ? (
            <p className="text-text-secondary mt-3 text-sm">
              Sua loja já tem um cardápio de exemplo.{' '}
              <Link
                href="/dashboard/catalog"
                className="text-brand-700 font-semibold underline underline-offset-4"
              >
                Troque nomes e preços
              </Link>{' '}
              antes de divulgar.
            </p>
          ) : null}
        </div>
        <div className="bg-papel rounded-xl px-4 py-1">
          <ul className="divide-border divide-y">
            {steps.map((step) => (
              <li key={step.key}>
                <Link
                  className="flex min-h-11 items-center gap-3 py-2 text-sm"
                  href={step.href}
                  aria-current={step === next ? 'step' : undefined}
                >
                  {step.done ? (
                    <Check size={18} className="text-[#296044]" aria-hidden />
                  ) : (
                    <Circle size={16} aria-hidden />
                  )}
                  <span className="sr-only">{step.done ? 'Concluído' : 'Pendente'}</span>
                  <span className={step === next ? 'text-brand-700 font-bold' : 'font-medium'}>
                    {step.title}
                  </span>
                  <ChevronRight className="ml-auto shrink-0" size={16} aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
          <Link
            href={assistant}
            className="border-border flex min-h-12 items-center justify-center border-t border-dashed text-center text-sm font-semibold underline underline-offset-4"
          >
            Ver todas as etapas
          </Link>
          {catalog.done && (
            <Link
              href={assistant + '#simulacao'}
              className="text-brand-700 flex min-h-11 items-center justify-center text-sm font-semibold underline underline-offset-4"
            >
              Simular um pedido
            </Link>
          )}
        </div>
      </div>
    </section>
  );
}
