'use client';

import { useSelection } from './plan-selection';
import { DEFAULT_PLAN, MARKETING_PLANS, formatBRL, findMarketingPlan } from '@/content/marketing';
import { useId, useRef, useState } from 'react';

import { trackMarketingEvent } from '@/lib/marketing/analytics';

export function calculateSavings(
  orders: number,
  ticket: number,
  ratePercent: number,
  monthlyPrice = DEFAULT_PLAN.monthlyPrice,
  extraCosts = 0,
) {
  const monthlyRevenue = orders * ticket;
  const monthlyCommission = (monthlyRevenue * ratePercent) / 100;
  const monthlySavings = Math.round((monthlyCommission - monthlyPrice - extraCosts) * 100) / 100;
  return { monthlyRevenue, monthlyCommission, monthlySavings, yearlySavings: monthlySavings * 12 };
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
      <div className="flex flex-wrap items-baseline justify-between gap-2">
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
  const { plan, select } = useSelection();
  const [orders, setOrders] = useState(60),
    [ticket, setTicket] = useState(50),
    [rate, setRate] = useState(15),
    [extra, setExtra] = useState(0);
  const used = useRef(false);
  const result = calculateSavings(orders, ticket, rate, plan.monthlyPrice, extra);
  return (
    <div className="grid overflow-hidden rounded-2xl lg:grid-cols-2">
      <div
        className="bg-kraft p-5 sm:p-8"
        onChange={() => {
          if (!used.current) {
            used.current = true;
            trackMarketingEvent('calculator_used', { plan: plan.slug });
          }
        }}
      >
        <RangeField
          label="Pedidos pelo link por mês"
          min={0}
          max={2000}
          step={5}
          value={orders}
          display={String(orders)}
          onChange={setOrders}
        />
        <RangeField
          label="Valor médio do pedido"
          min={5}
          max={250}
          step={1}
          value={ticket}
          display={formatBRL(ticket, { cents: false })}
          onChange={setTicket}
        />
        <RangeField
          label="Taxa atual do aplicativo"
          min={0}
          max={40}
          step={0.5}
          value={rate}
          display={rate.toLocaleString('pt-BR') + '%'}
          onChange={setRate}
        />
        <RangeField
          label="Custos extras por mês"
          min={0}
          max={5000}
          step={10}
          value={extra}
          display={formatBRL(extra, { cents: false })}
          onChange={setExtra}
        />
        <p className="text-sm">Inclua gastos adicionais com entregas, pagamentos e divulgação.</p>
        <label className="mt-5 block text-sm font-semibold">
          Plano escolhido
          <select
            className="bg-papel mt-2 block min-h-11 w-full rounded-lg p-2 text-base"
            value={plan.slug}
            onChange={(e) => {
              const next = findMarketingPlan(e.target.value);
              if (next) select(next);
            }}
          >
            {MARKETING_PLANS.map((p) => (
              <option key={p.slug} value={p.slug}>
                {p.name} · R$ {p.monthlyPrice}/mês
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="bg-tinta text-papel flex flex-col justify-center p-5 sm:p-8">
        <dl className="space-y-4 border-b border-dashed border-white/40 pb-6">
          {[
            ['Taxas evitadas', result.monthlyCommission],
            ['Mensalidade', plan.monthlyPrice],
            ['Custos extras', extra],
          ].map(([label, value]) => (
            <div key={label} className="flex flex-wrap justify-between gap-1">
              <dt>{label}</dt>
              <dd className="font-mono">{formatBRL(Number(value))}</dd>
            </div>
          ))}
        </dl>
        <div className="mt-6" aria-live="polite">
          <p>
            {result.monthlySavings < 0 ? 'Custo adicional estimado' : 'Economia estimada'} por mês
          </p>
          <p className="mt-1 font-mono text-2xl sm:text-4xl">
            {formatBRL(Math.abs(result.monthlySavings))}
          </p>
        </div>
        <p className="text-papel/80 mt-4 text-sm">
          Estimativa com os valores informados. Só entram na conta os custos extras que você
          incluir.
        </p>
        <a
          href={'/comecar?plano=' + plan.slug}
          data-track="cta_click"
          data-track-location="calculadora"
          className="bg-brand-600 hover:bg-brand-700 mt-6 rounded-xl p-4 text-center font-semibold text-white"
        >
          Testar o {plan.name} grátis →
        </a>
      </div>
    </div>
  );
}
