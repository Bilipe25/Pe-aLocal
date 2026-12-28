'use client';

import { useEffect, useEffectEvent, useState, useTransition } from 'react';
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
}: {
  data: AdvancedReportsDTO;
  selected: ReportPeriodPreset;
  isPending: boolean;
  onSelectPeriod: (input: ReportsPeriodInput) => void;
}) {
  const [customOpen, setCustomOpen] = useState(false);
  const [startLocalDate, setStartLocalDate] = useState(data.period.startLocalDate);
  const [endLocalDate, setEndLocalDate] = useState(data.period.endLocalDate);
  const { todayLocalDate } = data.period;

  return (
    <header>
      <h1 className="font-display text-text-primary text-[1.875rem] leading-9 font-semibold tracking-[-0.01em] xl:text-4xl xl:leading-11">
        Relatórios
      </h1>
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

function SalesCard({ data }: { data: AdvancedReportsDTO }) {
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
    <section className="overview-card" aria-labelledby="reports-sales-title">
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
        <div className="grid grid-cols-[1fr_1.25fr_1fr] divide-x divide-[var(--overview-divider)] border-y border-[var(--overview-divider)]">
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

function TopProducts({ data }: { data: AdvancedReportsDTO }) {
  const products = data.products.top;
  const most = products[0]?.quantity ?? 1;
  return (
    <section className="overview-card" aria-labelledby="reports-top-title">
      <header className="overview-card-heading">
        <h2 id="reports-top-title" className="overview-section-title">
          Mais vendidos
        </h2>
      </header>
      {products.length > 0 ? (
        <ol className="space-y-3 px-4 pb-4">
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
              <span
                className="bg-surface-tertiary mt-1.5 block h-1.5 overflow-hidden rounded-full"
                aria-hidden="true"
              >
                <span
                  className="bg-brand-700 block h-full rounded-full"
                  style={{ width: `${(product.quantity / most) * 100}%` }}
                />
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-text-secondary px-4 pb-4 text-sm">Nenhum produto vendido no período.</p>
      )}
    </section>
  );
}

function WhatToDo({ data }: { data: AdvancedReportsDTO }) {
  // Com poucos pedidos num dos períodos, qualquer dica seria palpite.
  const tips =
    data.intelligenceState === 'READY' ? data.insights.filter((insight) => ADVICE[insight.id]) : [];
  return (
    <section className="overview-card" aria-labelledby="reports-todo-title">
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
              <li
                key={insight.id}
                className="flex gap-3 border-t border-[var(--overview-divider)] px-4 py-3"
              >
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

function SalesChart({ data }: { data: AdvancedReportsDTO }) {
  const title = SERIES_TITLE[data.period.granularity];
  const maxSales = Math.max(1, ...data.series.map((item) => item.salesCents));
  const width = 720;
  const plotTop = 22;
  const plotBottom = 185;
  const plotHeight = plotBottom - plotTop;
  const spacing = data.series.length > 1 ? width / (data.series.length - 1) : width / 2;
  const points = data.series.map((item, index) => ({
    ...item,
    x: data.series.length > 1 ? index * spacing : width / 2,
    y: plotBottom - (item.salesCents / maxSales) * plotHeight,
  }));
  const labelEvery = Math.max(1, Math.ceil(data.series.length / 6));

  return (
    <section className="overview-card min-w-0" aria-labelledby="reports-chart-title">
      <header className="overview-card-heading">
        <h2 id="reports-chart-title" className="overview-section-title">
          {title}
        </h2>
      </header>

      <div className="hidden px-4 sm:block" aria-hidden="true">
        <svg viewBox={`0 0 ${width} 225`} className="h-auto w-full overflow-visible">
          {[0, 0.5, 1].map((ratio) => {
            const y = plotBottom - ratio * plotHeight;
            return (
              <line
                key={ratio}
                x1="0"
                x2={width}
                y1={y}
                y2={y}
                className="stroke-border"
                strokeDasharray={ratio === 0 ? undefined : '4 6'}
              />
            );
          })}
          <polyline
            points={points.map(({ x, y }) => `${x},${y}`).join(' ')}
            fill="none"
            className="stroke-brand-700"
            strokeWidth="4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {points.map((point, index) => {
            const last = index === points.length - 1;
            // A última sempre aparece; a vizinha cede o lugar para as duas não se encostarem.
            const labelled =
              last || (index % labelEvery === 0 && points.length - 1 - index >= labelEvery / 2);
            return (
              <g key={point.key}>
                <circle
                  cx={point.x}
                  cy={point.y}
                  r="5"
                  className="fill-surface stroke-brand-700"
                  strokeWidth="3"
                />
                {labelled ? (
                  <text
                    x={point.x}
                    y="216"
                    textAnchor={
                      points.length === 1
                        ? 'middle'
                        : index === 0
                          ? 'start'
                          : last
                            ? 'end'
                            : 'middle'
                    }
                    className="fill-text-secondary text-xs"
                  >
                    {point.label}
                  </text>
                ) : null}
              </g>
            );
          })}
        </svg>
      </div>

      <ul className="space-y-2.5 px-4 pb-4 sm:hidden">
        {data.series.map((item) => (
          <li
            key={item.key}
            className="grid grid-cols-[5.25rem_minmax(0,1fr)_5.5rem] items-center gap-2 text-[13px]"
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
            <span className="text-text-primary text-right font-semibold">
              {formatCurrency(item.salesCents)}
            </span>
          </li>
        ))}
      </ul>

      <details className="mx-4 mt-2 mb-2 hidden border-t border-[var(--overview-divider)] sm:block">
        <summary
          className={cn(
            'text-brand-700 inline-flex min-h-11 cursor-pointer items-center rounded-lg text-sm font-semibold',
            FOCUS,
          )}
        >
          Ver os valores
        </summary>
        <table className="mb-2 w-full text-left text-sm">
          <caption className="sr-only">{title}</caption>
          <thead className="text-text-secondary">
            <tr>
              <th scope="col" className="border-border border-b py-2 font-semibold">
                Quando
              </th>
              <th scope="col" className="border-border border-b py-2 text-right font-semibold">
                Pedidos
              </th>
              <th scope="col" className="border-border border-b py-2 text-right font-semibold">
                Vendas
              </th>
            </tr>
          </thead>
          <tbody>
            {data.series.map((item) => (
              <tr key={item.key}>
                <th scope="row" className="border-border border-b py-2 font-medium">
                  {item.fullLabel}
                </th>
                <td className="border-border border-b py-2 text-right">
                  {formatInteger(item.orderCount)}
                </td>
                <td className="border-border border-b py-2 text-right">
                  {formatCurrency(item.salesCents)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </section>
  );
}

const MOVEMENT_STYLE = {
  UP: { icon: TrendingUp, tone: 'text-success' },
  DOWN: { icon: TrendingDown, tone: 'text-error' },
  NEW: { icon: Plus, tone: 'text-info' },
} as const;

function ProductMovements({ data }: { data: AdvancedReportsDTO }) {
  const { movements } = data.products;
  if (movements.length === 0) return null;
  return (
    <section className="overview-card" aria-labelledby="reports-movements-title">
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
              className="flex items-center gap-3 border-t border-[var(--overview-divider)] px-4 py-2.5"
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

function TimesSection({ data }: { data: AdvancedReportsDTO }) {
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
    <section className="overview-card" aria-labelledby="reports-times-title">
      <header className="overview-card-heading">
        <h2 id="reports-times-title" className="overview-section-title">
          Tempo e horários
        </h2>
      </header>
      <dl>
        {rows.map((row) => (
          <div
            key={row.label}
            className="grid grid-cols-[1fr_auto] gap-x-4 border-t border-[var(--overview-divider)] px-4 py-2.5"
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

function ModalitiesSection({ data }: { data: AdvancedReportsDTO }) {
  return (
    <section className="overview-card" aria-labelledby="reports-modalities-title">
      <header className="overview-card-heading">
        <h2 id="reports-modalities-title" className="overview-section-title">
          Entrega, retirada e salão
        </h2>
      </header>
      <ul>
        {data.modalities.map((modality) => (
          <li
            key={modality.modality}
            className="flex items-center justify-between gap-3 border-t border-[var(--overview-divider)] px-4 py-2.5"
          >
            <span className="text-text-primary text-sm font-semibold">{modality.label}</span>
            <span className="text-text-secondary text-right text-[13px] leading-[18px]">
              <span className="text-text-primary block text-sm font-bold">
                {formatInteger(modality.orderCount)}{' '}
                {modality.orderCount === 1 ? 'pedido' : 'pedidos'} (
                {formatPercent(modality.sharePercent)})
              </span>
              {modality.orderCount > 0
                ? `Média de ${formatCurrency(modality.averageTicketCents)}`
                : null}
            </span>
          </li>
        ))}
      </ul>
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
      <div className="mt-12 grid gap-3 lg:grid-cols-2">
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

export function ReportsDashboard({ initialData }: { initialData: AdvancedReportsDTO }) {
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
      />
      {error ? <InlineError message={error} onRetry={() => load(lastInput)} /> : null}
      <div className={cn('transition-opacity', isPending && 'pointer-events-none opacity-50')}>
        {data.summary.orderCount === 0 ? (
          <ReportsEmptyState data={data} />
        ) : (
          <>
            <div className="mt-3 grid items-start gap-3 lg:grid-cols-2">
              <SalesCard data={data} />
              <TopProducts data={data} />
            </div>
            <div className="mt-3 grid gap-3">
              <WhatToDo data={data} />
              <SalesChart data={data} />
            </div>
            <div className="mt-3 grid items-start gap-3 lg:grid-cols-2">
              <ProductMovements data={data} />
              <TimesSection data={data} />
              <ModalitiesSection data={data} />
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
