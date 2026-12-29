'use client';

import { useEffect, useEffectEvent, useState, useTransition, type ReactNode } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  CalendarRange,
  ChevronDown,
  Lightbulb,
  PackageOpen,
  Plus,
  RefreshCw,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import { getAdvancedReportsAction } from '@/features/reports/actions';
import { parseReportsPeriod, reportsPeriodQuery } from '@/features/reports/period-url';
import { cn, formatCurrency } from '@/lib/utils';
import type {
  AdvancedReportInsight,
  AdvancedReportsDTO,
  ReportDurationComparison,
  ReportMetricComparison,
  ReportPeriodPreset,
  ReportsPeriodInput,
} from '@/types/reports';

const PERIOD_OPTIONS: Array<{ preset: Exclude<ReportPeriodPreset, 'CUSTOM'>; label: string }> = [
  { preset: 'TODAY', label: 'Hoje' },
  { preset: 'YESTERDAY', label: 'Ontem' },
  { preset: 'LAST_7_DAYS', label: '7 dias' },
  { preset: 'THIS_MONTH', label: 'Este mês' },
];

const FOCUS =
  'focus-visible:ring-brand-500 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none';

type CardProps = { data: AdvancedReportsDTO; className?: string };
const COLUMN = 'contents md:flex md:min-w-0 md:flex-1 md:flex-col md:gap-3';

/** O que o lojista pode fazer sobre cada destaque. Os demais só repetem números da tela. */
const ADVICE: Partial<Record<AdvancedReportInsight['id'], string>> = {
  PREPARATION_BOTTLENECK:
    'Veja se falta gente na cozinha nesse horário ou avise um prazo maior ao cliente.',
  ACCEPTANCE_CHANGE: 'Confira se o som de pedido novo está ligado e quem fica de olho na tela.',
  PRODUCT_GROWTH: 'Confira se há ingredientes para não faltar.',
  PRODUCT_DECLINE: 'Veja se ele ficou esgotado, mudou de preço ou saiu da vista no cardápio.',
  PEAK_HOUR: 'Deixe a equipe completa e os ingredientes prontos antes desse horário.',
};

function formatInteger(value: number) {
  return value.toLocaleString('pt-BR');
}

function formatPercent(value: number) {
  return `${value.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;
}

function formatDuration(seconds: number | null) {
  if (seconds === null) return 'Sem dados';
  if (seconds < 60) return `${seconds}s`;
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60);
  const remaining = seconds % 60;
  if (hours > 0) {
    const minutesWithinHour = minutes % 60;
    return `${hours}h ${String(minutesWithinHour).padStart(2, '0')}min ${String(remaining).padStart(2, '0')}s`;
  }
  return remaining > 0 ? `${minutes}min ${String(remaining).padStart(2, '0')}s` : `${minutes}min`;
}

function ReportsHeader({
  data,
  selected,
  isPending,
  onSelectPeriod,
  assistant,
}: {
  data: AdvancedReportsDTO;
  selected: ReportPeriodPreset;
  isPending: boolean;
  onSelectPeriod: (input: ReportsPeriodInput) => void;
  assistant: ReactNode;
}) {
  const [customOpen, setCustomOpen] = useState(false);
  const [startLocalDate, setStartLocalDate] = useState(data.period.startLocalDate);
  const [endLocalDate, setEndLocalDate] = useState(data.period.endLocalDate);
  const { todayLocalDate } = data.period;

  return (
    <header>
      <div className="flex min-h-11 items-center justify-between gap-2">
        <h1 className="font-display text-text-primary text-[1.875rem] leading-9 font-semibold tracking-[-0.01em] xl:text-4xl xl:leading-11">
          Relatórios
        </h1>
        {assistant}
      </div>
      <div
        role="group"
        aria-label="Período do relatório"
        className="border-border bg-surface mt-3 grid grid-cols-4 gap-1 rounded-xl border p-1 sm:max-w-md"
      >
        {PERIOD_OPTIONS.map((option) => (
          <button
            key={option.preset}
            type="button"
            disabled={isPending}
            aria-pressed={selected === option.preset}
            onClick={() => {
              setCustomOpen(false);
              onSelectPeriod({ preset: option.preset });
            }}
            className={cn(
              'min-h-11 rounded-lg px-1 text-sm font-semibold whitespace-nowrap disabled:cursor-wait',
              FOCUS,
              selected === option.preset
                ? 'bg-brand-600 text-white'
                : 'text-text-secondary hover:bg-surface-secondary hover:text-text-primary',
            )}
          >
            {option.label}
          </button>
        ))}
      </div>
      <div className="mt-1 flex items-center justify-between gap-3 sm:max-w-md">
        <p className="text-text-secondary min-w-0 text-[13px] leading-[18px]" aria-live="polite">
          {isPending ? 'Atualizando…' : data.period.label}
        </p>
        <button
          type="button"
          disabled={isPending}
          aria-expanded={customOpen}
          aria-controls="reports-custom-period"
          onClick={() => {
            setStartLocalDate(data.period.startLocalDate);
            setEndLocalDate(data.period.endLocalDate);
            setCustomOpen((open) => !open);
          }}
          className={cn(
            'text-brand-700 inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg px-1 text-sm font-semibold hover:underline disabled:cursor-wait',
            FOCUS,
          )}
        >
          <CalendarRange className="h-4 w-4" aria-hidden="true" />
          Escolher datas
        </button>
      </div>

      {customOpen ? (
        <form
          id="reports-custom-period"
          className="overview-card mt-1 grid grid-cols-2 gap-3 p-4 sm:max-w-xl sm:grid-cols-[1fr_1fr_auto] sm:items-end"
          onSubmit={(event) => {
            event.preventDefault();
            setCustomOpen(false);
            onSelectPeriod({ preset: 'CUSTOM', startLocalDate, endLocalDate });
          }}
        >
          {[
            {
              label: 'De',
              value: startLocalDate,
              min: undefined,
              max: endLocalDate || todayLocalDate,
              onChange: setStartLocalDate,
            },
            {
              label: 'Até',
              value: endLocalDate,
              min: startLocalDate,
              max: todayLocalDate,
              onChange: setEndLocalDate,
            },
          ].map((field) => (
            <label key={field.label} className="text-text-primary min-w-0 text-sm font-medium">
              {field.label}
              <input
                type="date"
                required
                value={field.value}
                min={field.min}
                max={field.max}
                onChange={(event) => field.onChange(event.target.value)}
                className={cn(
                  'border-border bg-surface text-text-primary mt-1 block h-11 w-full min-w-0 rounded-lg border px-2 text-base',
                  FOCUS,
                )}
              />
            </label>
          ))}
          <Button type="submit" className="col-span-2 min-h-11 sm:col-span-1">
            Ver período
          </Button>
          <p className="text-text-secondary col-span-2 text-[13px] sm:col-span-3">
            Até 365 dias por vez.
          </p>
        </form>
      ) : null}
    </header>
  );
}

/** A cor diz se a mudança é boa para a loja; a seta, para que lado foi. */
function Change({
  comparison,
  goodWhen = 'UP',
  before,
  showPercent = false,
}: {
  comparison: ReportMetricComparison;
  goodWhen?: 'UP' | 'DOWN';
  before: string;
  showPercent?: boolean;
}) {
  const moved = comparison.direction === 'UP' || comparison.direction === 'DOWN';
  const Icon = comparison.direction === 'UP' ? ArrowUpRight : ArrowDownRight;
  const tone = comparison.direction === goodWhen ? 'text-success' : 'text-error';
  return (
    <dd className="text-text-secondary flex flex-wrap items-center gap-x-1.5 text-[13px] leading-[18px]">
      {moved ? (
        <span className={cn('inline-flex items-center gap-1 font-semibold', tone)}>
          <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {showPercent && comparison.changePercent !== null ? (
            `${formatPercent(Math.abs(comparison.changePercent))} a ${comparison.direction === 'UP' ? 'mais' : 'menos'}`
          ) : (
            <span className="sr-only">{comparison.direction === 'UP' ? 'Subiu' : 'Caiu'}</span>
          )}
        </span>
      ) : null}
      <span>antes {before}</span>
    </dd>
  );
}

function SalesCard({ data, className }: CardProps) {
  const { summary, period } = data;
  const { previous, comparisons } = summary;
  const stats = [
    {
      label: 'Pedidos',
      value: formatInteger(summary.orderCount),
      comparison: comparisons.orderCount,
      before: previous && formatInteger(previous.orderCount),
    },
    {
      label: 'Média',
      value: formatCurrency(summary.averageTicketCents),
      comparison: comparisons.averageTicket,
      before: previous && formatCurrency(previous.averageTicketCents),
    },
    {
      label: 'Cancelados',
      value: formatInteger(summary.cancelledOrders),
      comparison: comparisons.cancelledOrders,
      before: previous && formatInteger(previous.cancelledOrders),
      goodWhen: 'DOWN' as const,
    },
  ];

  return (
    <section className={cn('overview-card', className)} aria-labelledby="reports-sales-title">
      <h2 id="reports-sales-title" className="sr-only">
        Quanto vendi
      </h2>
      <dl>
        <div className="px-4 pt-3 pb-3">
          <dt className="text-text-secondary text-[13px]">Vendas</dt>
          <dd className="text-text-primary text-[32px] leading-[38px] font-bold">
            {formatCurrency(summary.salesCents)}
          </dd>
          {previous ? (
            <Change
              comparison={comparisons.sales}
              before={formatCurrency(previous.salesCents)}
              showPercent
            />
          ) : null}
          {summary.pendingCents > 0 ? (
            <dd className="text-text-secondary text-[13px] leading-[18px]">
              Falta receber {formatCurrency(summary.pendingCents)}
            </dd>
          ) : null}
        </div>
        <div className="divide-border border-border grid grid-cols-[1fr_1.25fr_1fr] divide-x border-y">
          {stats.map((stat) => (
            <div key={stat.label} className="min-w-0 py-2.5 pr-1 pl-3 first:pl-4">
              <dt className="text-text-secondary text-[13px]">{stat.label}</dt>
              <dd className="text-text-primary text-[17px] leading-6 font-bold">{stat.value}</dd>
              {stat.before ? (
                <Change
                  comparison={stat.comparison}
                  before={stat.before}
                  goodWhen={stat.goodWhen}
                />
              ) : null}
            </div>
          ))}
        </div>
      </dl>
      <p className="text-text-secondary px-4 py-2.5 text-[13px] leading-[18px]">
        {previous
          ? `“Antes” é ${period.comparisonLabel.toLowerCase()}.`
          : 'A comparação aparece quando a loja tiver um período anterior completo.'}
        {summary.refundedOrders > 0
          ? ` ${formatInteger(summary.refundedOrders)} ${summary.refundedOrders === 1 ? 'pedido devolvido' : 'pedidos devolvidos'} (${formatCurrency(summary.refundedCents)}) fora das vendas.`
          : null}
      </p>
    </section>
  );
}

function TopProducts({ data, className }: CardProps) {
  const [showAll, setShowAll] = useState(false);
  const { top } = data.products;
  const products = showAll ? top : top.slice(0, 5);
  const most = products[0]?.quantity ?? 1;
  return (
    <section className={cn('overview-card', className)} aria-labelledby="reports-top-title">
      <header className="overview-card-heading">
        <h2 id="reports-top-title" className="overview-section-title">
          Mais vendidos
        </h2>
      </header>
      {products.length > 0 ? (
        <ol id="reports-top-list" className="space-y-3 px-4 pb-4">
          {products.map((product) => (
            <li key={product.productId}>
              <div className="flex items-start justify-between gap-3 text-sm leading-5">
                <span className="text-text-primary min-w-0 font-semibold break-words">
                  {product.name}
                </span>
                <span className="text-text-primary shrink-0 font-bold">
                  {formatInteger(product.quantity)}
                  <span className="text-text-secondary font-normal">
                    {product.quantity === 1 ? ' vendido' : ' vendidos'}
                  </span>
                </span>
              </div>
              <div className="mt-0.5 flex items-center gap-3">
                <span
                  className="bg-surface-tertiary block h-1.5 min-w-0 flex-1 overflow-hidden rounded-full"
                  aria-hidden="true"
                >
                  <span
                    className="bg-brand-700 block h-full rounded-full"
                    style={{ width: `${(product.quantity / most) * 100}%` }}
                  />
                </span>
                <span className="text-text-secondary min-w-20 shrink-0 text-right text-[13px] leading-[18px]">
                  {formatCurrency(product.salesCents)}
                </span>
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-text-secondary px-4 pb-4 text-sm">Nenhum produto vendido no período.</p>
      )}
      {top.length > 5 ? (
        <button
          type="button"
          aria-expanded={showAll}
          aria-controls="reports-top-list"
          onClick={() => setShowAll((current) => !current)}
          className={cn(
            'border-border text-brand-700 flex min-h-11 w-full items-center justify-center gap-1.5 rounded-b-xl border-t text-sm font-semibold',
            FOCUS,
          )}
        >
          {showAll ? 'Mostrar só 5' : `Ver os ${top.length} mais vendidos`}
          <ChevronDown
            className={cn('h-4 w-4 transition-transform', showAll && 'rotate-180')}
            aria-hidden="true"
          />
        </button>
      ) : null}
    </section>
  );
}

function WhatToDo({ data, className }: CardProps) {
  // Com poucos pedidos num dos períodos, qualquer dica seria palpite.
  const tips =
    data.intelligenceState === 'READY' ? data.insights.filter((insight) => ADVICE[insight.id]) : [];
  return (
    <section className={cn('overview-card', className)} aria-labelledby="reports-todo-title">
      <header className="overview-card-heading">
        <h2 id="reports-todo-title" className="overview-section-title">
          O que fazer
        </h2>
      </header>
      {tips.length > 0 ? (
        <ul>
          {tips.map((insight) => {
            const attention = insight.tone === 'ATTENTION';
            const Icon = attention ? AlertTriangle : Lightbulb;
            return (
              <li key={insight.id} className="border-border flex gap-3 border-t px-4 py-3">
                <span
                  className={cn(
                    'overview-todo-icon',
                    attention ? 'bg-warning-light text-warning' : 'bg-info-light text-info',
                  )}
                >
                  <Icon size={20} aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <h3 className="text-text-primary text-[15px] leading-5 font-semibold">
                    {insight.title}
                  </h3>
                  <p className="text-text-secondary mt-0.5 text-[13px] leading-[18px]">
                    {insight.description}
                  </p>
                  <p className="text-text-primary mt-1 text-sm leading-5">{ADVICE[insight.id]}</p>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-text-secondary px-4 pb-4 text-sm leading-5">
          {data.intelligenceState === 'READY'
            ? 'Nada fora do normal neste período.'
            : 'As dicas aparecem quando houver pedidos suficientes para comparar.'}
        </p>
      )}
    </section>
  );
}

const SERIES_TITLE = {
  HOUR: 'Vendas por hora',
  DAY: 'Vendas por dia',
  WEEK: 'Vendas por semana',
} as const;

function SalesChart({ data, className }: CardProps) {
  const maxSales = Math.max(1, ...data.series.map((item) => item.salesCents));
  return (
    <section className={cn('overview-card', className)} aria-labelledby="reports-chart-title">
      <header className="overview-card-heading">
        <h2 id="reports-chart-title" className="overview-section-title">
          {SERIES_TITLE[data.period.granularity]}
        </h2>
      </header>
      <ul className="space-y-2.5 px-4 pb-4">
        {data.series.map((item) => (
          <li
            key={item.key}
            className="grid grid-cols-[5.25rem_minmax(0,1fr)_5.5rem] items-center gap-2 text-[13px] xl:grid-cols-[5.25rem_minmax(0,1fr)_5.5rem_5.5rem]"
          >
            <span className="text-text-secondary">{item.label}</span>
            <span
              className="bg-surface-tertiary h-2.5 overflow-hidden rounded-full"
              aria-hidden="true"
            >
              <span
                className="bg-brand-700 block h-full rounded-full"
                style={{ width: `${(item.salesCents / maxSales) * 100}%` }}
              />
            </span>
            <span className="text-text-secondary hidden text-right xl:block">
              {formatInteger(item.orderCount)} {item.orderCount === 1 ? 'pedido' : 'pedidos'}
            </span>
            <span className="text-text-primary text-right font-semibold">
              {formatCurrency(item.salesCents)}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

const MOVEMENT_STYLE = {
  UP: { icon: TrendingUp, tone: 'text-success' },
  DOWN: { icon: TrendingDown, tone: 'text-error' },
  NEW: { icon: Plus, tone: 'text-info' },
} as const;

const STOPPED_STATUS = {
  ON_SALE: 'Está à venda no Catálogo',
  SOLD_OUT: 'Está esgotado no Catálogo',
  PAUSED: 'Está pausado no Catálogo',
} as const;

function StoppedProducts({ data, className }: CardProps) {
  const { stopped } = data.products;
  if (stopped.length === 0) return null;
  return (
    <section className={cn('overview-card', className)} aria-labelledby="reports-stopped-title">
      <header className="overview-card-heading">
        <h2 id="reports-stopped-title" className="overview-section-title">
          Pararam de vender
        </h2>
      </header>
      <ul>
        {stopped.map((product) => (
          <li
            key={product.productId}
            className="border-border flex items-center justify-between gap-3 border-t px-4 py-2.5"
          >
            <div className="min-w-0">
              <p className="text-text-primary text-sm leading-5 font-semibold break-words">
                {product.name}
              </p>
              <p className="text-text-secondary text-[13px] leading-[18px]">
                {STOPPED_STATUS[product.status]}
              </p>
            </div>
            <p className="text-text-secondary shrink-0 text-right text-[13px] leading-[18px]">
              <span className="text-error block text-sm font-bold">0 vendidos</span>
              antes {formatInteger(product.previousQuantity)}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ExtrasList({
  title,
  items,
}: {
  title: string;
  items: AdvancedReportsDTO['products']['addOns'];
}) {
  if (items.length === 0) return null;
  return (
    <div className="border-border border-t px-4 py-2.5">
      <h3 className="text-text-secondary text-[13px] leading-[18px]">{title}</h3>
      <ul className="mt-1 space-y-2">
        {items.map((item) => (
          <li key={item.name} className="flex items-start justify-between gap-3 text-sm leading-5">
            <span className="text-text-primary min-w-0 font-semibold break-words">{item.name}</span>
            <span className="text-text-primary shrink-0 text-right font-bold">
              {formatInteger(item.quantity)}
              <span className="text-text-secondary font-normal">
                {item.quantity === 1 ? ' vendido' : ' vendidos'}
              </span>
              <span className="text-text-secondary block text-[13px] leading-[18px] font-normal">
                {formatCurrency(item.salesCents)}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ExtrasSection({ data, className }: CardProps) {
  const { addOns, combos } = data.products;
  if (addOns.length + combos.length === 0) return null;
  return (
    <section className={cn('overview-card', className)} aria-labelledby="reports-extras-title">
      <header className="overview-card-heading">
        <h2 id="reports-extras-title" className="overview-section-title">
          Adicionais e combos
        </h2>
      </header>
      <ExtrasList title="Adicionais pagos" items={addOns} />
      <ExtrasList title="Combos" items={combos} />
    </section>
  );
}

function ProductMovements({ data, className }: CardProps) {
  // Quem parou de vender já tem o próprio cartão.
  const stopped = new Set(data.products.stopped.map((product) => product.productId));
  const movements = data.products.movements.filter((product) => !stopped.has(product.productId));
  if (movements.length === 0) return null;
  return (
    <section className={cn('overview-card', className)} aria-labelledby="reports-movements-title">
      <header className="overview-card-heading">
        <h2 id="reports-movements-title" className="overview-section-title">
          Produtos que mudaram
        </h2>
      </header>
      <ul>
        {movements.map((product) => {
          const { icon: Icon, tone } = MOVEMENT_STYLE[product.direction];
          return (
            <li
              key={product.productId}
              className="border-border flex items-center gap-3 border-t px-4 py-2.5"
            >
              <Icon className={cn('h-5 w-5 shrink-0', tone)} aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="text-text-primary text-sm leading-5 font-semibold break-words">
                  {product.name}
                </p>
                <p className="text-text-secondary text-[13px] leading-[18px]">
                  {formatInteger(product.currentQuantity)}{' '}
                  {product.currentQuantity === 1 ? 'vendido' : 'vendidos'} · antes{' '}
                  {formatInteger(product.previousQuantity)}
                </p>
              </div>
              {product.direction === 'NEW' ? null : (
                <span className={cn('shrink-0 text-sm font-bold', tone)}>{product.label}</span>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function DurationDelta({ comparison }: { comparison: ReportDurationComparison }) {
  if (comparison.direction === 'NO_BASE') return null;
  return (
    <dd
      className={cn(
        'col-span-2 text-[13px] leading-[18px]',
        comparison.direction === 'STABLE' && 'text-text-secondary',
        comparison.direction === 'FASTER' && 'text-success',
        comparison.direction === 'SLOWER' && 'text-error',
      )}
    >
      {comparison.direction === 'STABLE' ? 'Quase igual ao período anterior' : comparison.label}
    </dd>
  );
}

function TimesSection({ data, className }: CardProps) {
  const { operation, hours } = data;
  const enoughData = data.intelligenceState === 'READY';
  const rows = [
    {
      label: 'Tempo para aceitar',
      value: formatDuration(operation.averageAcceptanceSeconds),
      comparison: operation.acceptanceComparison,
    },
    {
      label: 'Tempo de preparo',
      value: formatDuration(operation.averagePreparationSeconds),
      comparison: operation.preparationComparison,
    },
    operation.sla
      ? { label: 'Pedidos atrasados', value: formatInteger(operation.sla.attentionOrders) }
      : null,
    hours.peak
      ? {
          label: 'Horário com mais pedidos',
          value: hours.peak.label,
          detail: `${formatPercent(hours.peak.sharePercent)} dos pedidos`,
        }
      : null,
    enoughData && hours.quiet && hours.quiet.startHour !== hours.peak?.startHour
      ? {
          label: 'Horário com menos pedidos',
          value: hours.quiet.label,
          detail: `${formatPercent(hours.quiet.sharePercent)} dos pedidos`,
        }
      : null,
    hours.strongestWeekday
      ? { label: 'Dia com mais pedidos', value: hours.strongestWeekday.label }
      : null,
  ].filter((row) => row !== null);

  return (
    <section className={cn('overview-card', className)} aria-labelledby="reports-times-title">
      <header className="overview-card-heading">
        <h2 id="reports-times-title" className="overview-section-title">
          Tempo e horários
        </h2>
      </header>
      <dl>
        {rows.map((row) => (
          <div
            key={row.label}
            className="border-border grid grid-cols-[1fr_auto] gap-x-4 border-t px-4 py-2.5"
          >
            <dt className="text-text-primary text-sm">{row.label}</dt>
            <dd className="text-text-primary text-right text-sm font-bold">{row.value}</dd>
            {'comparison' in row && row.comparison ? (
              <DurationDelta comparison={row.comparison} />
            ) : null}
            {'detail' in row && row.detail ? (
              <dd className="text-text-secondary col-span-2 text-[13px] leading-[18px]">
                {row.detail}
              </dd>
            ) : null}
          </div>
        ))}
      </dl>
    </section>
  );
}

function ChannelsSection({ data, className }: CardProps) {
  const { channels, summary } = data;
  return (
    <section className={cn('overview-card', className)} aria-labelledby="reports-channels-title">
      <header className="overview-card-heading">
        <h2 id="reports-channels-title" className="overview-section-title">
          De onde vem a venda
        </h2>
      </header>
      <ul>
        {channels.map((channel) => (
          <li
            key={channel.channel}
            className="border-border flex items-start justify-between gap-3 border-t px-4 py-2.5"
          >
            <div className="min-w-0">
              <p className="text-text-primary text-sm leading-5 font-semibold">{channel.label}</p>
              <p className="text-text-secondary text-[13px] leading-[18px]">
                {formatInteger(channel.orderCount)}{' '}
                {channel.orderCount === 1 ? 'pedido' : 'pedidos'} · média{' '}
                {formatCurrency(channel.averageTicketCents)}
              </p>
            </div>
            <p className="text-text-secondary shrink-0 text-right text-[13px] leading-[18px]">
              <span className="text-text-primary block text-sm leading-5 font-bold">
                {formatCurrency(channel.salesCents)}
              </span>
              {formatPercent(channel.sharePercent)}
            </p>
          </li>
        ))}
      </ul>
      <p className="border-border text-text-primary flex items-start justify-between gap-3 border-t px-4 py-2.5 text-sm leading-5 font-bold">
        <span>
          Total{' '}
          <span className="text-text-secondary text-[13px] font-normal">
            {formatInteger(summary.orderCount)} {summary.orderCount === 1 ? 'pedido' : 'pedidos'}
          </span>
        </span>
        <span>{formatCurrency(summary.salesCents)}</span>
      </p>
    </section>
  );
}

function ReportsEmptyState({ data }: { data: AdvancedReportsDTO }) {
  const { cancelledOrders } = data.summary;
  const { preset, endLocalDate, todayLocalDate } = data.period;
  return (
    <section className="overview-card mt-3 px-5 py-10 text-center">
      <PackageOpen className="text-text-secondary mx-auto h-10 w-10" aria-hidden="true" />
      <h2 className="overview-section-title text-text-primary mt-3">
        {preset === 'TODAY'
          ? 'Ainda sem vendas hoje'
          : preset === 'YESTERDAY'
            ? 'Sem vendas ontem'
            : 'Sem vendas neste período'}
      </h2>
      <p className="text-text-secondary mx-auto mt-1 max-w-sm text-sm leading-5">
        {endLocalDate === todayLocalDate
          ? 'Os números aparecem com o primeiro pedido.'
          : 'Escolha outro período para ver os números.'}
        {cancelledOrders > 0
          ? ` ${formatInteger(cancelledOrders)} ${cancelledOrders === 1 ? 'pedido foi cancelado' : 'pedidos foram cancelados'}.`
          : null}
      </p>
    </section>
  );
}

export function ReportsLoadingState() {
  return (
    <div
      className="mx-auto w-full max-w-7xl animate-pulse"
      aria-label="Carregando relatórios"
      role="status"
    >
      <div className="bg-surface-tertiary h-9 w-44 rounded-lg" />
      <div className="bg-surface-tertiary mt-3 h-[54px] rounded-xl sm:max-w-md" />
      <div className="mt-12 grid gap-3 md:grid-cols-2">
        <div className="bg-surface-tertiary h-56 rounded-2xl" />
        <div className="bg-surface-tertiary h-56 rounded-2xl" />
      </div>
      <div className="bg-surface-tertiary mt-3 h-72 rounded-2xl" />
      <span className="sr-only">Carregando relatórios…</span>
    </div>
  );
}

export function ReportsErrorState({
  message,
  onRetry,
}: {
  message?: string;
  onRetry?: () => void;
}) {
  return (
    <section className="border-border bg-surface mx-auto w-full max-w-3xl rounded-2xl border px-5 py-12 text-center sm:px-8">
      <AlertCircle className="text-error mx-auto h-10 w-10" aria-hidden="true" />
      <h1 className="font-display text-text-primary mt-4 text-xl font-bold">
        Não foi possível carregar os relatórios
      </h1>
      <p className="text-text-secondary mx-auto mt-2 max-w-lg text-sm leading-6">
        {message ?? 'Seus pedidos continuam seguros. Volte ao painel e tente novamente mais tarde.'}
      </p>
      {onRetry ? (
        <Button className="mt-6 min-h-11" onClick={onRetry}>
          Tentar novamente
        </Button>
      ) : null}
    </section>
  );
}

function InlineError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div
      className="border-error/25 bg-error-light text-text-primary mt-6 flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-center sm:justify-between"
      role="alert"
    >
      <div className="flex gap-3">
        <AlertCircle className="text-error mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
        <div>
          <p className="text-sm font-semibold">Não foi possível atualizar este período</p>
          <p className="text-text-secondary mt-1 text-sm">
            {message} Os dados anteriores continuam visíveis.
          </p>
        </div>
      </div>
      <Button type="button" variant="outline" className="min-h-11 shrink-0" onClick={onRetry}>
        <RefreshCw className="h-4 w-4" aria-hidden="true" /> Tentar novamente
      </Button>
    </div>
  );
}

function shownPeriod({ period }: AdvancedReportsDTO): ReportsPeriodInput {
  return period.preset === 'CUSTOM'
    ? {
        preset: 'CUSTOM',
        startLocalDate: period.startLocalDate,
        endLocalDate: period.endLocalDate,
      }
    : { preset: period.preset };
}

export function ReportsDashboard({
  initialData,
  assistant = null,
}: {
  initialData: AdvancedReportsDTO;
  /** Botão da IA. Fica ao lado do título: flutuando, ele cobria os números. */
  assistant?: ReactNode;
}) {
  const [data, setData] = useState(initialData);
  const [lastInput, setLastInput] = useState(() => shownPeriod(initialData));
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function load(input: ReportsPeriodInput) {
    setLastInput(input);
    setError(null);
    startTransition(async () => {
      // Sem internet a chamada falha antes de chegar ao servidor: a tela fica como está.
      const result = await getAdvancedReportsAction(input).catch(() => null);
      if (!result) {
        setError('Sem resposta do servidor. Confira a internet e tente de novo.');
        return;
      }
      if (!result.success) {
        setError(result.error.message);
        return;
      }
      setData(result.data);
      window.history.replaceState(null, '', reportsPeriodQuery(input));
    });
  }

  // Ao voltar de outra tela, o Next devolve a primeira versão da página com o último endereço.
  const matchAddress = useEffectEvent(() => {
    const wanted = parseReportsPeriod(
      Object.fromEntries(new URLSearchParams(window.location.search)),
    );
    if (reportsPeriodQuery(wanted) !== reportsPeriodQuery(shownPeriod(data))) load(wanted);
  });
  useEffect(() => {
    const timer = window.setTimeout(() => matchAddress());
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <div className="mx-auto w-full max-w-7xl" aria-busy={isPending}>
      <ReportsHeader
        data={data}
        selected={isPending ? lastInput.preset : data.period.preset}
        isPending={isPending}
        onSelectPeriod={load}
        assistant={assistant}
      />
      {error ? <InlineError message={error} onRetry={() => load(lastInput)} /> : null}
      <div className={cn('transition-opacity', isPending && 'pointer-events-none opacity-50')}>
        {data.summary.orderCount === 0 ? (
          <ReportsEmptyState data={data} />
        ) : (
          <>
            {/*
              No tablet e no computador são duas colunas independentes: um cartão curto não deixa
              vão embaixo dele. No celular elas se desfazem e a ordem vem do `order` de cada cartão.
            */}
            <div className="mt-3 flex flex-col gap-3 md:flex-row md:items-start">
              <div className={COLUMN}>
                <SalesCard data={data} className="order-1" />
                <WhatToDo data={data} className="order-3" />
                <StoppedProducts data={data} className="order-5" />
                <ProductMovements data={data} className="order-6" />
                <ChannelsSection data={data} className="order-9" />
              </div>
              <div className={COLUMN}>
                <TopProducts data={data} className="order-2" />
                <SalesChart data={data} className="order-4" />
                <ExtrasSection data={data} className="order-7" />
                <TimesSection data={data} className="order-8" />
              </div>
            </div>
          </>
        )}
        <details className="group mt-3">
          <summary
            className={cn(
              'text-text-primary flex min-h-11 cursor-pointer list-none items-center justify-between gap-4 rounded-lg px-1 text-sm font-semibold [&::-webkit-details-marker]:hidden',
              FOCUS,
            )}
          >
            Como calculamos
            <ChevronDown
              className="h-4 w-4 transition-transform group-open:rotate-180"
              aria-hidden="true"
            />
          </summary>
          <ul className="text-text-secondary max-w-3xl list-disc space-y-1 pr-1 pb-2 pl-5 text-sm leading-5">
            <li>Vendas somam os pedidos feitos no período, pagos ou não.</li>
            <li>A taxa de entrega entra na conta e os descontos já saíram.</li>
            <li>Cancelados, devolvidos e Pix online não pago ficam fora.</li>
            <li>Balcão é o pedido para levar lançado no PDV. Mesa inclui o que o garçom lança.</li>
            <li>
              O valor de cada produto já tem os adicionais e ainda não tem descontos. O do combo é o
              preço cobrado.
            </li>
            <li>Os itens de um combo também contam em Mais vendidos.</li>
            <li>A madrugada conta para a noite anterior.</li>
            <li>A comparação usa os mesmos dias da semana e para na mesma hora.</li>
            <li>
              O Fechamento mostra o dinheiro recebido no dia, com a taxa de serviço das mesas. Por
              isso pode ser diferente.
            </li>
          </ul>
        </details>
      </div>
    </div>
  );
}
