'use client';

import { useState, type ReactNode } from 'react';
import { ChevronDown, History } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { formatOperationalDuration, formatPromisedFulfillment } from '@/domain/orders/order-time';
import { useOrderHistory } from '@/hooks/use-orders';
import { cn } from '@/lib/utils';
import type { OrderDetailsDTO, OrderHistoryItemDTO } from '@/types/order-query';
import type { OrderPrintCopy, OrderStatus } from '@prisma/client';
import { CANCEL_REASONS } from './cancel-order-dialog';
import { statusMap } from './order-card';

function formatMoment(value: string, timeZone: string) {
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone,
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));
}

function formatTime(value: string, timeZone: string) {
  return new Intl.DateTimeFormat('pt-BR', { timeZone, hour: '2-digit', minute: '2-digit' }).format(
    new Date(value),
  );
}

const PRINT_COPY_LABEL: Record<OrderPrintCopy, string> = {
  KITCHEN: 'Cozinha',
  COURIER: 'Entregador',
  CANCELLATION: 'Aviso de cancelado',
};

type OrderPrint = NonNullable<OrderDetailsDTO['prints']>[number];

export function describePrint(print: OrderPrint, time: string) {
  const label = PRINT_COPY_LABEL[print.copy];
  if (print.status !== 'PRINTED') return `${label}: enviada às ${time}, confira se saiu`;
  if (print.printCount > 1) return `${label}: ${print.printCount} vezes, a última às ${time}`;
  return `${label}: impressa às ${time}`;
}

const SOURCE_LABEL: Record<OrderHistoryItemDTO['source'], string> = {
  CUSTOMER: 'Cliente',
  DASHBOARD: 'Painel',
  SYSTEM: 'Sistema',
  WEBHOOK: 'Webhook',
  SUPPORT: 'Suporte',
  QUEUE: 'Fila',
};

const PAYMENT_EVENT_LABEL: Record<string, string> = {
  INITIAL_PENDING: 'Pagamento criado',
  PENDING_CUSTOMER_REPORTED_PAID: 'Pagamento informado pelo cliente',
  PENDING_PAID: 'Pagamento confirmado',
  CUSTOMER_REPORTED_PAID_PAID: 'Pagamento confirmado',
  CUSTOMER_REPORTED_PAID_FAILED: 'Pagamento não identificado',
  FAILED_PENDING: 'Pagamento reaberto para análise',
  PENDING_CANCELLED: 'Pagamento cancelado',
  CUSTOMER_REPORTED_PAID_CANCELLED: 'Pagamento cancelado',
  FAILED_CANCELLED: 'Pagamento cancelado',
  PAID_REFUNDED: 'Pagamento reembolsado',
};

interface ProgressEvent {
  key: string;
  at: string;
  title: string;
  who?: string;
  reason?: string | null;
  note?: string | null;
}

/** Marcos gravados no pedido. Completam o histórico, que pode faltar ou vir em partes. */
function milestones(order: OrderDetailsDTO): ProgressEvent[] {
  const marks: Array<[OrderStatus, string | null]> = [
    ['PENDING', order.createdAt],
    ['CONFIRMED', order.acceptedAt],
    ['PREPARING', order.preparingAt],
    ['READY', order.readyAt],
    ['OUT_FOR_DELIVERY', order.dispatchedAt],
    ['DELIVERED', order.deliveredAt],
    ['CANCELLED', order.cancelledAt],
  ];
  if (!marks.some(([status, at]) => at && status === order.status)) {
    marks.push([order.status, order.statusChangedAt]);
  }
  return marks.flatMap(([status, at]) =>
    at ? [{ key: `mark-${status}`, at, title: statusMap[status].label }] : [],
  );
}

/** Etapas e pagamento numa lista só, do mais recente para o mais antigo. */
export function orderProgressEvents(
  order: OrderDetailsDTO,
  history: OrderHistoryItemDTO[],
): ProgressEvent[] {
  // Um marco só aparece quando o histórico carregado não traz aquela etapa.
  const covered = new Set(history.map((entry) => statusMap[entry.toStatus].label));
  return [
    ...milestones(order).filter((mark) => !covered.has(mark.title)),
    ...history.map((entry) => ({
      key: entry.id,
      at: entry.createdAt,
      title: entry.isUndo
        ? `Desfeito para ${statusMap[entry.toStatus].label}`
        : entry.fromStatus
          ? `${statusMap[entry.fromStatus].label} → ${statusMap[entry.toStatus].label}`
          : statusMap[entry.toStatus].label,
      who: `${entry.actorName} · ${SOURCE_LABEL[entry.source]}${
        entry.versionTo === null ? '' : ` · versão ${entry.versionTo}`
      }`,
      reason: entry.reasonCode,
      note: entry.note,
    })),
    ...order.recentPaymentHistory.map((entry) => ({
      key: entry.id,
      at: entry.createdAt,
      title: PAYMENT_EVENT_LABEL[entry.action] ?? 'Pagamento atualizado',
      who: entry.actorName,
      note: entry.note,
    })),
  ].sort((left, right) => new Date(right.at).getTime() - new Date(left.at).getTime());
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-text-secondary text-xs">{label}</dt>
      {children}
    </div>
  );
}

const FACT_VALUE = 'text-text-primary mt-0.5 text-sm font-medium break-words';

/** Tudo o que aconteceu com o pedido: etapas, pagamento, tempos e impressões. */
export function OrderProgress({
  order,
  storeId,
  authorizationScope,
  timeZone,
}: {
  order: OrderDetailsDTO;
  storeId: string;
  authorizationScope: string;
  timeZone: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const canViewHistory = order.allowedActions.viewHistory;
  const historyQuery = useOrderHistory(
    storeId,
    authorizationScope,
    order.id,
    expanded && canViewHistory,
  );
  const history = historyQuery.data?.pages.flatMap((page) => page.items) ?? order.recentHistory;
  const events = orderProgressEvents(order, history);
  const { durations, alerts, stageLabel, elapsedMinutes } = order.operational;
  const finished = order.status === 'DELIVERED' || order.status === 'CANCELLED';
  const promised = formatPromisedFulfillment(
    order.promisedFulfillmentMinAt,
    order.promisedFulfillmentMaxAt,
    timeZone,
    new Date(order.operational.stageStartedAt).getTime() + elapsedMinutes * 60_000,
    !finished,
  );
  const times = (
    [
      ['Aceite', durations.acceptanceMinutes],
      ['Preparo', durations.preparationMinutes],
      ['Pronto', durations.readyMinutes],
      ['Entrega', durations.deliveryMinutes],
      ['Total', durations.totalMinutes],
    ] as const
  ).filter(([, minutes]) => minutes !== null);

  return (
    <section aria-labelledby={`progress-heading-${order.id}`}>
      <button
        type="button"
        className="focus-visible:ring-brand-500 text-text-primary flex min-h-14 w-full items-center gap-3 rounded-2xl px-4 text-left focus-visible:ring-2 focus-visible:outline-none"
        aria-expanded={expanded}
        aria-controls={`progress-content-${order.id}`}
        onClick={() => setExpanded((current) => !current)}
      >
        <History className="text-text-secondary size-5 shrink-0" aria-hidden="true" />
        <span
          id={`progress-heading-${order.id}`}
          className="min-w-0 flex-1 text-[0.9375rem] font-semibold"
        >
          Andamento do pedido
        </span>
        <ChevronDown
          className={cn(
            'text-text-secondary size-5 shrink-0 transition-transform duration-200 motion-reduce:transition-none',
            expanded && 'rotate-180',
          )}
          aria-hidden="true"
        />
      </button>
      {expanded ? (
        <div id={`progress-content-${order.id}`} className="space-y-4 px-4 pb-4">
          {historyQuery.error ? (
            <p className="bg-error-light text-error rounded-lg px-3 py-2 text-sm" role="status">
              Não foi possível atualizar o andamento. Tente novamente.
            </p>
          ) : null}
          <ol aria-label="Andamento do pedido">
            {events.map((event, index) => (
              <li
                key={event.key}
                className="relative grid grid-cols-[0.75rem_1fr] gap-3 pb-3.5 text-sm last:pb-0"
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    'relative z-10 mt-1 size-3 rounded-full border-2',
                    index === 0
                      ? 'border-garrafa-900 bg-garrafa-900'
                      : 'border-border-hover bg-surface',
                  )}
                />
                {index < events.length - 1 ? (
                  <span
                    aria-hidden="true"
                    className="bg-border absolute top-4 bottom-0 left-[0.34375rem] w-px"
                  />
                ) : null}
                <div className="min-w-0">
                  <div className="flex items-start justify-between gap-3">
                    <span className="text-text-primary min-w-0 font-semibold">{event.title}</span>
                    <time className="text-text-secondary shrink-0" dateTime={event.at}>
                      {formatMoment(event.at, timeZone)}
                    </time>
                  </div>
                  {event.who ? <p className="text-text-secondary text-xs">{event.who}</p> : null}
                  {event.reason ? (
                    <p className="text-text-secondary mt-1 text-xs font-medium">
                      Motivo:{' '}
                      {CANCEL_REASONS.find((reason) => reason.value === event.reason)?.label ??
                        event.reason.replaceAll('_', ' ')}
                    </p>
                  ) : null}
                  {event.note ? (
                    <p className="text-text-secondary mt-1 text-xs break-words whitespace-pre-wrap">
                      {event.note}
                    </p>
                  ) : null}
                </div>
              </li>
            ))}
          </ol>
          {canViewHistory ? (
            <Button
              variant="outline"
              size="sm"
              className="min-h-11"
              onClick={() =>
                void (historyQuery.hasNextPage
                  ? historyQuery.fetchNextPage()
                  : historyQuery.refetch())
              }
              disabled={historyQuery.isFetching}
            >
              {historyQuery.isFetching
                ? 'Carregando…'
                : historyQuery.hasNextPage
                  ? 'Carregar mais'
                  : 'Atualizar andamento'}
            </Button>
          ) : null}
          <dl className="border-border grid grid-cols-2 gap-x-3 gap-y-3 border-t pt-4">
            <Fact label="Etapa atual">
              <dd className={FACT_VALUE}>
                {stageLabel}
                {finished ? '' : ` · há ${formatOperationalDuration(elapsedMinutes)}`}
              </dd>
            </Fact>
            {times.map(([label, minutes]) => (
              <Fact
                key={label}
                label={label === 'Total' ? 'Tempo total' : `Tempo de ${label.toLowerCase()}`}
              >
                <dd className={FACT_VALUE}>{formatOperationalDuration(minutes)}</dd>
              </Fact>
            ))}
            {promised ? (
              <Fact label="Prometido ao cliente">
                <dd className={FACT_VALUE}>{promised.label}</dd>
              </Fact>
            ) : null}
            {alerts.length > 0 ? (
              <Fact label="Avisos da etapa">
                {alerts.map((alert) => (
                  <dd key={alert.code} className={FACT_VALUE}>
                    {alert.label}
                  </dd>
                ))}
              </Fact>
            ) : null}
            {order.prints?.length ? (
              <Fact label="Impressão">
                {order.prints.map((print) => (
                  <dd key={print.copy} className={FACT_VALUE}>
                    {describePrint(print, formatTime(print.at, timeZone))}
                  </dd>
                ))}
              </Fact>
            ) : null}
            {order.lastChangedBy ? (
              <Fact label="Última alteração por">
                <dd className={FACT_VALUE}>{order.lastChangedBy}</dd>
              </Fact>
            ) : null}
            {order.payment.providerOrderId ? (
              <Fact label="Cobrança no Mercado Pago">
                <dd className="text-text-primary mt-0.5 font-mono text-xs break-all select-all">
                  {order.payment.providerOrderId}
                </dd>
              </Fact>
            ) : null}
          </dl>
        </div>
      ) : null}
    </section>
  );
}
