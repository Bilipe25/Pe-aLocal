'use client';

import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { ORDER_FINISHED_STATUSES } from '@/features/orders/query-constants';
import { cn, formatCurrency } from '@/lib/utils';
import type {
  OrderBoardFilters,
  OrderHistorySummaryDTO,
  OrderQueueItemDTO,
} from '@/types/order-query';

const MODALITY = { DELIVERY: 'Entrega', PICKUP: 'Retirada', DINE_IN: 'Salão' } as const;
const METHOD = {
  PIX: 'Pix',
  CASH: 'Dinheiro',
  CARD_ON_DELIVERY: 'Cartão',
  CARD_IN_PERSON: 'Cartão',
} as const;

/** Soma dias a uma data local (AAAA-MM-DD), sem depender do fuso do aparelho. */
export function shiftLocalDate(localDate: string, days: number) {
  const date = new Date(`${localDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** "Hoje, 27 de dez", "Ontem, 26 de dez", "Sex., 25 de dez". */
export function historyDayLabel(localDate: string, today: string) {
  const date = new Date(`${localDate}T00:00:00Z`);
  const format = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat('pt-BR', { ...options, timeZone: 'UTC' }).format(date);
  const month = format({ month: 'short' }).replace('.', '');
  const year = localDate.slice(0, 4) === today.slice(0, 4) ? '' : ` de ${localDate.slice(0, 4)}`;
  const weekday = format({ weekday: 'short' });
  const prefix =
    localDate === today
      ? 'Hoje'
      : localDate === shiftLocalDate(today, -1)
        ? 'Ontem'
        : weekday.charAt(0).toUpperCase() + weekday.slice(1);
  return `${prefix}, ${date.getUTCDate()} de ${month}${year}`;
}

/** "3 concluídos · R$ 137,90 · 1 cancelado". A soma é só dos concluídos. */
export function historySummaryLine(summary: OrderHistorySummaryDTO) {
  return [
    `${summary.completed} ${summary.completed === 1 ? 'concluído' : 'concluídos'}`,
    summary.completedTotal === null ? null : formatCurrency(summary.completedTotal),
    `${summary.cancelled} ${summary.cancelled === 1 ? 'cancelado' : 'cancelados'}`,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** Forma de pagamento; diz a situação só quando ela foge do esperado. */
export function historyPaymentLabel(
  order: Pick<OrderQueueItemDTO, 'paymentMethod' | 'paymentStatus' | 'status'>,
) {
  const method = METHOD[order.paymentMethod];
  if (order.paymentStatus === 'REFUNDED') return `${method} · devolvido`;
  if (order.status === 'CANCELLED') {
    return order.paymentStatus === 'PAID' ? `${method} · pago` : method;
  }
  return order.paymentStatus === 'PAID' ? method : `${method} · não confirmado`;
}

const DAY_BUTTON =
  'border-border bg-surface text-text-primary focus-visible:ring-brand-500 inline-flex size-11 shrink-0 items-center justify-center rounded-xl border focus-visible:ring-2 focus-visible:outline-none enabled:hover:bg-surface-secondary disabled:opacity-45';

export function OrderHistoryDay({
  value,
  today,
  onChange,
}: {
  value: string;
  today: string;
  onChange: (localDate: string) => void;
}) {
  const atToday = value >= today;
  return (
    <div className="flex items-center gap-2" role="group" aria-label="Dia do histórico">
      <button
        type="button"
        className={DAY_BUTTON}
        aria-label="Dia anterior"
        onClick={() => onChange(shiftLocalDate(value, -1))}
      >
        <ChevronLeft className="size-5" aria-hidden="true" />
      </button>
      <label className="border-border bg-surface text-text-primary hover:bg-surface-secondary has-[input:focus-visible]:ring-brand-500 relative inline-flex h-11 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl border px-3.5 text-[0.9375rem] font-bold whitespace-nowrap has-[input:focus-visible]:ring-2 md:flex-none">
        <CalendarDays className="size-[1.125rem] shrink-0" aria-hidden="true" />
        <span aria-live="polite">{historyDayLabel(value, today)}</span>
        {/* O calendário é o do próprio aparelho, por cima do texto. */}
        <input
          key={value}
          type="date"
          defaultValue={value}
          max={today}
          aria-label="Escolher o dia do histórico"
          className="absolute inset-0 size-full cursor-pointer opacity-0"
          onClick={(event) => {
            try {
              event.currentTarget.showPicker?.();
            } catch {
              // Sem o atalho, o aparelho abre o calendário do jeito dele.
            }
          }}
          onChange={(event) => {
            const next = event.target.value;
            if (next >= '2020-01-01' && next <= today) onChange(next);
          }}
        />
      </label>
      <button
        type="button"
        className={DAY_BUTTON}
        aria-label="Dia seguinte"
        disabled={atToday}
        onClick={() => onChange(shiftLocalDate(value, 1))}
      >
        <ChevronRight className="size-5" aria-hidden="true" />
      </button>
    </div>
  );
}

export function OrderHistoryStatusFilter({
  statuses,
  summary,
  onChange,
}: {
  statuses: OrderBoardFilters['statuses'];
  summary: OrderHistorySummaryDTO | undefined;
  onChange: (statuses: NonNullable<OrderBoardFilters['statuses']>) => void;
}) {
  const only = statuses?.length === 1 ? statuses[0] : undefined;
  const options = [
    {
      only: undefined,
      label: 'Todos',
      count: summary && summary.completed + summary.cancelled,
      statuses: ORDER_FINISHED_STATUSES,
    },
    {
      only: 'DELIVERED',
      label: 'Concluídos',
      count: summary?.completed,
      statuses: ['DELIVERED' as const],
    },
    {
      only: 'CANCELLED',
      label: 'Cancelados',
      count: summary?.cancelled,
      statuses: ['CANCELLED' as const],
    },
  ];
  return (
    <div
      className="flex flex-wrap gap-2 max-[359px]:gap-1.5"
      role="group"
      aria-label="Situação dos pedidos"
    >
      {options.map((option) => (
        <button
          key={option.label}
          type="button"
          aria-pressed={only === option.only}
          onClick={() => onChange([...option.statuses])}
          className={cn(
            'focus-visible:ring-brand-500 inline-flex h-11 items-center rounded-full border px-3.5 text-[0.9375rem] font-semibold whitespace-nowrap focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none max-[359px]:px-2 max-[359px]:text-sm md:px-4',
            only === option.only
              ? 'bg-garrafa-900 border-garrafa-900! text-white'
              : 'border-border bg-surface text-text-primary hover:bg-surface-secondary',
          )}
        >
          {option.count === undefined ? option.label : `${option.label} ${option.count}`}
        </button>
      ))}
    </div>
  );
}

function StatusPill({ cancelled }: { cancelled: boolean }) {
  return (
    <span
      className={cn(
        'inline-flex rounded-full px-2.5 py-1 text-xs leading-4 font-bold',
        cancelled ? 'bg-error-light text-error' : 'bg-success-light text-success',
      )}
    >
      {cancelled ? 'Cancelado' : 'Concluído'}
    </span>
  );
}

function Total({ order }: { order: OrderQueueItemDTO }) {
  const value = formatCurrency(order.total);
  if (order.status !== 'CANCELLED') return <strong className="font-bold">{value}</strong>;
  return (
    <>
      <span className="sr-only">Fora da soma: </span>
      <s className="text-text-secondary font-semibold">{value}</s>
    </>
  );
}

/** Tabela no tablet e no computador; lista compacta no celular. */
export function OrderHistoryList({
  orders,
  timeZone,
  selectedOrderId,
  filtered,
  onSelect,
}: {
  orders: OrderQueueItemDTO[];
  timeZone: string;
  selectedOrderId: string | null;
  filtered: boolean;
  onSelect: (orderId: string) => void;
}) {
  const clock = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone });
  const time = (order: OrderQueueItemDTO) => clock.format(new Date(order.statusChangedAt));

  if (!orders.length) {
    return (
      <p className="border-border bg-surface text-text-secondary rounded-[0.875rem] border px-4 py-10 text-center text-[0.9375rem]">
        {filtered
          ? 'Nenhum pedido deste dia com esses filtros.'
          : 'Nenhum pedido concluído ou cancelado neste dia.'}
      </p>
    );
  }

  return (
    <div className="border-border bg-surface overflow-hidden rounded-[0.875rem] border">
      <ul className="divide-border divide-y md:hidden" aria-label="Pedidos do dia">
        {orders.map((order) => (
          <li key={order.id}>
            <button
              type="button"
              data-order-trigger={order.id}
              onClick={() => onSelect(order.id)}
              className="hover:bg-surface-secondary focus-visible:ring-brand-500 flex min-h-16 w-full items-center gap-3 px-4 py-3 text-left focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset"
            >
              <span className="min-w-0 flex-1">
                <span className="text-text-primary block truncate text-[0.9375rem] font-bold">
                  #{order.orderNumber} · {order.customerDisplayName}
                </span>
                <span className="text-text-secondary mt-0.5 block text-sm">
                  {time(order)} · {MODALITY[order.modality]} · {historyPaymentLabel(order)}
                </span>
              </span>
              <span className="text-text-primary flex shrink-0 flex-col items-end gap-1 text-[0.9375rem]">
                <span>
                  <Total order={order} />
                </span>
                {order.status === 'CANCELLED' ? <StatusPill cancelled /> : null}
              </span>
              <ChevronRight className="text-text-secondary size-4 shrink-0" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>

      <table className="hidden w-full table-fixed text-left text-sm md:table lg:text-[0.9375rem]">
        <caption className="sr-only">Pedidos do dia</caption>
        <thead className="bg-surface-secondary text-text-secondary text-[0.8125rem] lg:text-sm">
          <tr className="[&>th]:px-2 [&>th]:py-3 [&>th]:font-semibold lg:[&>th]:px-3 xl:[&>th]:px-4 [&>th:first-child]:pl-3">
            <th scope="col" className="w-16 lg:w-20 xl:w-28">
              Pedido
            </th>
            <th scope="col" className="w-[5.25rem] lg:w-28 xl:w-32">
              Finalizado
            </th>
            <th scope="col">Cliente</th>
            <th scope="col" className="w-[4.5rem] lg:w-24 xl:w-32">
              Tipo
            </th>
            <th scope="col" className="w-[5.25rem] lg:w-32 xl:w-44">
              Pagamento
            </th>
            <th scope="col" className="w-24 lg:w-32 xl:w-36">
              Situação
            </th>
            <th scope="col" className="w-[5.5rem] text-right lg:w-28 xl:w-32">
              Total
            </th>
            <th scope="col" className="w-8 lg:w-10 xl:w-14">
              <span className="sr-only">Abrir</span>
            </th>
          </tr>
        </thead>
        <tbody className="divide-border divide-y">
          {orders.map((order) => (
            <tr
              key={order.id}
              onClick={() => onSelect(order.id)}
              data-selected={selectedOrderId === order.id || undefined}
              className="border-border hover:bg-surface-secondary data-selected:bg-brand-50 cursor-pointer border-t [&>td]:px-2 [&>td]:py-2 lg:[&>td]:px-3 xl:[&>td]:px-4 [&>td:first-child]:pl-3"
            >
              <td>
                <button
                  type="button"
                  data-order-trigger={order.id}
                  aria-label={`Abrir pedido ${order.orderNumber}`}
                  onClick={(event) => {
                    event.stopPropagation();
                    onSelect(order.id);
                  }}
                  className="text-text-primary focus-visible:ring-brand-500 -ml-1 min-h-11 rounded-lg px-1 font-bold focus-visible:ring-2 focus-visible:outline-none"
                >
                  #{order.orderNumber}
                </button>
              </td>
              <td>{time(order)}</td>
              <td className="truncate font-semibold" title={order.customerDisplayName}>
                {order.customerDisplayName}
              </td>
              <td>{MODALITY[order.modality]}</td>
              <td>{historyPaymentLabel(order)}</td>
              <td>
                <StatusPill cancelled={order.status === 'CANCELLED'} />
              </td>
              <td className="text-right whitespace-nowrap">
                <Total order={order} />
              </td>
              <td>
                <ChevronRight className="ml-auto size-4" aria-hidden="true" />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function OrderHistorySkeleton() {
  return (
    <div
      role="status"
      aria-label="Carregando histórico"
      className="border-border bg-surface divide-border divide-y rounded-[0.875rem] border"
    >
      {Array.from({ length: 5 }, (_, index) => (
        <div key={index} className="flex h-16 items-center gap-4 px-4">
          <span className="bg-surface-tertiary h-4 w-12 animate-pulse rounded" />
          <span className="bg-surface-tertiary h-4 flex-1 animate-pulse rounded" />
          <span className="bg-surface-tertiary h-4 w-20 animate-pulse rounded" />
        </div>
      ))}
    </div>
  );
}

export function OrderHistoryLoadMore({
  loaded,
  total,
  loading,
  onLoadMore,
}: {
  loaded: number;
  total: number;
  loading: boolean;
  onLoadMore: () => void;
}) {
  return (
    <Button
      type="button"
      variant="outline"
      className="mx-auto h-11 rounded-xl px-5 text-[0.9375rem] font-semibold"
      disabled={loading}
      aria-busy={loading}
      onClick={onLoadMore}
    >
      {loading ? 'Carregando…' : `Ver mais · ${loaded} de ${total}`}
    </Button>
  );
}
