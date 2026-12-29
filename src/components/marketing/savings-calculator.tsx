'use client';
import { MERCHANT_BRAND_NAME } from '@/lib/brand/merchant-brand';
import { useInteractive } from '@/components/shared/use-interactive';

import { MessageCircle } from 'lucide-react';
import { useSelection } from './plan-selection';
import { formatBRL, type MarketingPlan } from '@/content/marketing';
import { formatPlanPrice } from '@/domain/billing/site-offer';
import { useId, useRef, useState } from 'react';

import { trackMarketingEvent } from '@/lib/marketing/analytics';

export function calculateSavings(
  orders: number,
  ticket: number,
  ratePercent: number,
  monthlyPrice: number,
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
  const interactive = useInteractive();
  const { plan, plans, select } = useSelection();
  const monthlyPrice = plan.monthlyPriceCents / 100;
  const [orders, setOrders] = useState(60),
    [ticket, setTicket] = useState(50),
    [rate, setRate] = useState(15),
    [extra, setExtra] = useState(0);
  const used = useRef(false);
  const result = calculateSavings(orders, ticket, rate, monthlyPrice, extra);
  const kind = result.monthlySavings < 0 ? 'Custo adicional estimado' : 'Economia estimada';
  const period = (amount: number) => formatBRL(Math.abs(amount));
  const share = [
    'Simulação do ' + MERCHANT_BRAND_NAME + ' · ' + plan.name,
    orders + ' pedidos/mês × ' + formatBRL(ticket),
    'Taxas evitadas (' +
      rate.toLocaleString('pt-BR') +
      '%): ' +
      formatBRL(result.monthlyCommission),
    'Mensalidade: ' + formatBRL(monthlyPrice),
    'Custos extras por mês: ' + formatBRL(extra),
    kind +
      ': ' +
      period(result.monthlySavings) +
      '/mês · ' +
      period(result.yearlySavings) +
      ' em 12 meses.',
    'Projeção com os mesmos valores todos os meses. Só inclui os custos informados.',
  ].join('\n');
  return (
    <div className="grid overflow-hidden rounded-2xl lg:grid-cols-2">
      <fieldset
        disabled={!interactive}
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
            onChange={(e) => select(e.target.value as MarketingPlan['slug'])}
          >
            {plans.map((p) => (
              <option key={p.slug} value={p.slug}>
                {p.name} · {formatPlanPrice(p.monthlyPriceCents)}/mês
              </option>
            ))}
          </select>
        </label>
      </fieldset>
      <div className="bg-tinta text-papel flex min-w-0 flex-col justify-center p-5 sm:p-8">
        <h3 className="font-display mb-5 text-2xl font-bold">Sua conta no {plan.name}</h3>
        <p className="text-papel/80 mb-4 text-sm">
          {orders} pedidos × {formatBRL(ticket)} · Taxa de {rate.toLocaleString('pt-BR')}%
        </p>
        <dl className="space-y-4 border-b border-dashed border-white/40 pb-6">
          {[
            ['Taxas evitadas', result.monthlyCommission],
            ['Mensalidade', monthlyPrice],
            ['Custos extras', extra],
          ].map(([label, value]) => (
            <div key={label} className="flex flex-wrap justify-between gap-1">
              <dt>{label}</dt>
              <dd className="font-mono">{formatBRL(Number(value))}</dd>
            </div>
          ))}
        </dl>
        <div className="mt-6" aria-live="polite">
          <p>{kind} por mês</p>
          <p key={result.monthlySavings} className="mk-value mt-1 font-mono text-2xl sm:text-4xl">
            {formatBRL(Math.abs(result.monthlySavings))}
          </p>
          <p className="mt-2 text-sm">
            Em 12 meses, <strong className="font-mono">{period(result.yearlySavings)}</strong>
          </p>
        </div>
        <p className="text-papel/80 mt-4 text-sm">
          Projeção com os mesmos valores todos os meses. Só entram na conta os custos extras que
          você incluir.
        </p>
        <a
          href={'/comecar?plano=' + plan.slug}
          data-track="cta_click"
          data-track-location="calculadora"
          className="bg-brand-600 hover:bg-brand-700 mt-6 rounded-xl p-4 text-center font-semibold text-white"
        >
          Testar o {plan.name} grátis →
        </a>
        <a
          href={'https://wa.me/?text=' + encodeURIComponent(share)}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => trackMarketingEvent('calculator_share', { plan: plan.slug })}
          className="mt-3 flex min-h-11 items-center justify-center gap-2 text-center text-sm font-semibold underline underline-offset-4"
        >
          <MessageCircle size={18} aria-hidden />
          Compartilhar no WhatsApp<span className="sr-only"> (abre em nova aba)</span>
        </a>
      </div>
    </div>
  );
}
