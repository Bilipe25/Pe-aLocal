'use client';

import { useId, useRef, useState } from 'react';

import { MARKETING_PLANS, formatBRL } from '@/content/marketing';
import { trackMarketingEvent } from '@/lib/marketing/analytics';

const RATE_OPTIONS = [
  { value: 15, label: 'Você entrega', hint: '~12% de comissão + pagamento online' },
  { value: 27, label: 'O aplicativo entrega', hint: '~23% de comissão + pagamento online' },
] as const;

const REFERENCE_PLAN =
  MARKETING_PLANS.find((plan) => plan.slug === 'profissional') ?? MARKETING_PLANS[0]!;

export function calculateSavings(orders: number, ticket: number, ratePercent: number) {
  const monthlyRevenue = orders * ticket;
  const monthlyCommission = monthlyRevenue * (ratePercent / 100);
  const monthlySavings = Math.max(0, monthlyCommission - REFERENCE_PLAN.monthlyPrice);
  return {
    monthlyRevenue,
    monthlyCommission,
    monthlySavings,
    yearlySavings: monthlySavings * 12,
  };
}

function RangeField({
  label,
  value,
  min,
  max,
  step,
  onChange,
  display,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
  display: string;
}) {
  const id = useId();
  return (
    <div>
      <div className="flex items-baseline justify-between gap-4">
        <label htmlFor={id} className="text-tinta/80 text-sm font-semibold">
          {label}
        </label>
        <output htmlFor={id} className="text-tinta font-mono text-lg font-bold">
          {display}
        </output>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        aria-valuetext={display}
        className="accent-brand-600 mt-3 h-11 w-full cursor-pointer"
      />
    </div>
  );
}

export function SavingsCalculator() {
  const [orders, setOrders] = useState(300);
  const [ticket, setTicket] = useState(50);
  const [rate, setRate] = useState<number>(RATE_OPTIONS[0].value);
  const rateGroupId = useId();
  const usedRef = useRef(false);

  function markUsed() {
    if (usedRef.current) return;
    usedRef.current = true;
    trackMarketingEvent('calculator_used');
  }

  function handleOrdersChange(value: number) {
    markUsed();
    setOrders(value);
  }

  function handleTicketChange(value: number) {
    markUsed();
    setTicket(value);
  }

  function handleRateChange(value: number) {
    markUsed();
    setRate(value);
  }

  const result = calculateSavings(orders, ticket, rate);
  const ctaHref = `/comecar?plano=${REFERENCE_PLAN.slug}&economia=${Math.round(result.monthlySavings)}`;

  return (
    <div className="grid overflow-hidden rounded-3xl shadow-lg lg:grid-cols-[1fr_1.05fr]">
      <div className="bg-kraft text-tinta space-y-7 p-6 sm:p-8">
        <RangeField
          label="Pedidos por mês no aplicativo"
          value={orders}
          min={30}
          max={2000}
          step={10}
          onChange={handleOrdersChange}
          display={orders.toLocaleString('pt-BR')}
        />
        <RangeField
          label="Valor médio do pedido"
          value={ticket}
          min={15}
          max={200}
          step={1}
          onChange={handleTicketChange}
          display={formatBRL(ticket, { cents: false })}
        />

        <fieldset>
          <legend id={rateGroupId} className="text-tinta/80 text-sm font-semibold">
            Quem faz a entrega hoje?
          </legend>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {RATE_OPTIONS.map((option) => {
              const checked = rate === option.value;
              return (
                <label
                  key={option.value}
                  className={`flex min-h-11 cursor-pointer flex-col rounded-xl border-2 px-4 py-3 transition-colors ${
                    checked
                      ? 'border-brand-600 bg-papel'
                      : 'border-tinta/15 bg-papel/50 hover:border-tinta/30'
                  }`}
                >
                  <input
                    type="radio"
                    name={rateGroupId}
                    value={option.value}
                    checked={checked}
                    onChange={() => handleRateChange(option.value)}
                    className="sr-only"
                  />
                  <span className="font-semibold">
                    {option.label}{' '}
                    <span className="text-tinta/60 font-mono text-sm">≈{option.value}%</span>
                  </span>
                  <span className="text-tinta/70 mt-0.5 text-xs">{option.hint}</span>
                </label>
              );
            })}
          </div>
        </fieldset>
      </div>

      <div className="bg-tinta text-papel flex flex-col p-6 sm:p-8" aria-live="polite">
        <p className="text-papel/70 text-sm">Você paga por mês em comissões e taxas</p>
        <p className="text-brand-300 mt-1 font-mono text-3xl font-bold sm:text-4xl">
          {formatBRL(result.monthlyCommission, { cents: false })}
        </p>

        <p className="text-papel/70 mt-6 text-sm">
          No PedidoLocal {REFERENCE_PLAN.name}, mensalidade fixa de
        </p>
        <p className="mt-1 font-mono text-2xl font-bold">
          {formatBRL(REFERENCE_PLAN.monthlyPrice)}
        </p>

        <div className="mk-dashed text-papel my-6" />

        <p className="text-papel/80 text-sm font-semibold">Fica com você por ano</p>
        <p className="mt-1 font-mono text-4xl font-bold text-[#8fd3a8] sm:text-5xl">
          {formatBRL(result.yearlySavings, { cents: false })}
        </p>
        <p className="text-papel/60 mt-2 text-xs leading-5">
          Estimativa considerando os pedidos que hoje passam pelo aplicativo vindo pelo seu canal.
          Taxas de marketplace divulgadas em 2026; variam por plano e região.
        </p>

        <a
          href={ctaHref}
          data-track="cta_click"
          data-track-location="calculadora"
          className="bg-brand-600 hover:bg-brand-700 mt-8 inline-flex min-h-12 items-center justify-center gap-2 rounded-xl px-6 text-base font-semibold text-white transition-colors"
        >
          Quero economizar isso <span aria-hidden="true">→</span>
        </a>
      </div>
    </div>
  );
}
