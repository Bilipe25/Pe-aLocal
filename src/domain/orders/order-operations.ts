import type { OrderModality, OrderStatus, PaymentMethod, PaymentStatus } from '@/types';
import { formatSlaAlertLabel } from './order-time';
import { getOrderOperationalSlaStage, type OrderOperationalSlaConfig } from './operational-sla';

export type OrderOperationalAlertCode =
  | 'ACCEPTANCE_OVERDUE'
  | 'PREPARATION_OVERDUE'
  | 'READY_WAITING_PICKUP'
  | 'READY_WAITING_DISPATCH'
  | 'DELIVERY_OVERDUE'
  | 'PAYMENT_REVIEW_REQUIRED'
  | 'PAYMENT_OVERDUE';

export interface OrderOperationalAlert {
  code: OrderOperationalAlertCode;
  label: string;
  severity: 'warning' | 'critical';
}

export interface OrderOperationalInput {
  status: OrderStatus;
  modality: OrderModality;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  createdAt: Date;
  acceptedAt: Date | null;
  preparingAt: Date | null;
  readyAt: Date | null;
  dispatchedAt: Date | null;
  deliveredAt: Date | null;
  cancelledAt: Date | null;
  statusChangedAt: Date;
  operationalStartedAt?: Date | null;
  /** Início do horário agendado; o relógio operacional só corre perto dele. */
  scheduledFor?: Date | null;
  operationalSla?: OrderOperationalSlaConfig;
  estimatedTimeMaxMinutes: number;
  /** Hora prometida ao cliente, gravada no pedido: é ela que define o atraso. */
  promisedFulfillmentMaxAt?: Date | null;
}

export interface OrderStageDurations {
  acceptanceMinutes: number | null;
  preparationMinutes: number | null;
  readyMinutes: number | null;
  deliveryMinutes: number | null;
  totalMinutes: number;
}

const CONFIRMED_ALERT_MINUTES = 5;
const READY_PICKUP_ALERT_MINUTES = 15;
const READY_DISPATCH_ALERT_MINUTES = 5;
const PAYMENT_ALERT_MINUTES = 10;
/** Mantém em sincronia com `SCHEDULED_ORDER_RELEASE_LEAD_MINUTES` (features/stores/scheduling). */
const SCHEDULED_RELEASE_LEAD_MINUTES = 60;

/**
 * Pedidos agendados aguardando aceite ou preparo só contam tempo a partir da janela de
 * liberação (1 h antes do horário), para não gerar alertas de atraso antecipados.
 */
export function operationalClockStart(
  input: Pick<OrderOperationalInput, 'status' | 'scheduledFor'>,
  stageStartedAt: Date,
) {
  if (!input.scheduledFor || (input.status !== 'PENDING' && input.status !== 'CONFIRMED')) {
    return stageStartedAt;
  }
  const releaseAt = new Date(
    input.scheduledFor.getTime() - SCHEDULED_RELEASE_LEAD_MINUTES * 60_000,
  );
  return releaseAt > stageStartedAt ? releaseAt : stageStartedAt;
}

/**
 * Minutos da etapa até a hora prometida. Pedido antigo, sem promessa gravada,
 * segue com o prazo atual da loja.
 */
function minutesUntilPromise(
  input: Pick<OrderOperationalInput, 'promisedFulfillmentMaxAt'>,
  stageStartedAt: Date,
  fallback: number,
) {
  if (!input.promisedFulfillmentMaxAt) return fallback;
  const left = input.promisedFulfillmentMaxAt.getTime() - stageStartedAt.getTime();
  return Math.max(1, Math.ceil(left / 60_000));
}

export function getOrderStageAlertThresholdMinutes(
  input: Pick<
    OrderOperationalInput,
    'status' | 'modality' | 'estimatedTimeMaxMinutes' | 'promisedFulfillmentMaxAt'
  >,
  stageStartedAt: Date,
) {
  switch (input.status) {
    case 'PENDING':
    case 'AWAITING_PAYMENT':
      return null;
    case 'CONFIRMED':
      return CONFIRMED_ALERT_MINUTES;
    case 'PREPARING':
      return minutesUntilPromise(input, stageStartedAt, Math.max(1, input.estimatedTimeMaxMinutes));
    case 'READY':
      return input.modality === 'DELIVERY'
        ? READY_DISPATCH_ALERT_MINUTES
        : READY_PICKUP_ALERT_MINUTES;
    case 'OUT_FOR_DELIVERY':
      return minutesUntilPromise(
        input,
        stageStartedAt,
        Math.max(15, input.estimatedTimeMaxMinutes),
      );
    case 'DELIVERED':
    case 'CANCELLED':
      return null;
  }
}

function minutesBetween(start: Date | null, end: Date | null) {
  if (!start || !end) return null;
  return Math.max(0, Math.floor((end.getTime() - start.getTime()) / 60_000));
}

/** Rótulo da etapa atual, o mesmo que o servidor envia no quadro de pedidos. */
export function getOrderStageLabel(status: OrderStatus, modality: OrderModality): string {
  switch (status) {
    case 'PENDING':
      return 'Aguardando aceite';
    case 'AWAITING_PAYMENT':
      return 'Aguardando pagamento';
    case 'CONFIRMED':
      return 'Aguardando preparo';
    case 'PREPARING':
      return 'Em preparo';
    case 'READY':
      return modality === 'PICKUP'
        ? 'Aguardando retirada'
        : modality === 'DINE_IN'
          ? 'Aguardando entrega na mesa'
          : 'Aguardando despacho';
    case 'OUT_FOR_DELIVERY':
      return 'Em entrega';
    case 'DELIVERED':
      return modality === 'DINE_IN' ? 'Servido' : 'Concluído';
    case 'CANCELLED':
      return 'Cancelado';
  }
}

function stageStartedAt(input: OrderOperationalInput): Date {
  switch (input.status) {
    case 'PENDING':
      return input.statusChangedAt;
    case 'AWAITING_PAYMENT':
      return input.createdAt;
    case 'CONFIRMED':
      return input.acceptedAt ?? input.statusChangedAt;
    case 'PREPARING':
      return input.preparingAt ?? input.statusChangedAt;
    case 'READY':
      return input.readyAt ?? input.statusChangedAt;
    case 'OUT_FOR_DELIVERY':
      return input.dispatchedAt ?? input.statusChangedAt;
    case 'DELIVERED':
      return input.deliveredAt ?? input.statusChangedAt;
    case 'CANCELLED':
      return input.cancelledAt ?? input.statusChangedAt;
  }
}

function currentStage(input: OrderOperationalInput) {
  return {
    label: getOrderStageLabel(input.status, input.modality),
    startedAt: stageStartedAt(input),
  };
}

function operationalAlert(
  input: OrderOperationalInput,
  elapsedMinutes: number,
  clockStart: Date,
): OrderOperationalAlert | null {
  const critical = (threshold: number) => elapsedMinutes >= threshold * 2;
  switch (input.status) {
    case 'PENDING': {
      if (!input.operationalSla) return null;
      const stage = getOrderOperationalSlaStage(
        {
          status: input.status,
          statusChangedAt: input.statusChangedAt,
          config: input.operationalSla,
        },
        new Date(input.statusChangedAt.getTime() + elapsedMinutes * 60_000),
      );
      if (stage !== 'WARNING' && stage !== 'CRITICAL') return null;
      return {
        code: 'ACCEPTANCE_OVERDUE',
        label:
          stage === 'CRITICAL'
            ? `Atenção: ${elapsedMinutes} min sem aceite`
            : `Precisa de atenção · ${elapsedMinutes} min sem aceite`,
        severity: stage === 'CRITICAL' ? 'critical' : 'warning',
      };
    }
    case 'AWAITING_PAYMENT':
      return null;
    case 'CONFIRMED':
      return elapsedMinutes >= CONFIRMED_ALERT_MINUTES
        ? {
            code: 'PREPARATION_OVERDUE',
            label: formatSlaAlertLabel(
              'Início do preparo',
              elapsedMinutes,
              CONFIRMED_ALERT_MINUTES,
            ),
            severity: critical(CONFIRMED_ALERT_MINUTES) ? 'critical' : 'warning',
          }
        : null;
    case 'PREPARING': {
      const threshold = getOrderStageAlertThresholdMinutes(input, clockStart)!;
      return elapsedMinutes >= threshold
        ? {
            code: 'PREPARATION_OVERDUE',
            label: formatSlaAlertLabel('Preparo', elapsedMinutes, threshold),
            severity: critical(threshold) ? 'critical' : 'warning',
          }
        : null;
    }
    case 'READY': {
      const pickup = input.modality !== 'DELIVERY';
      const threshold = pickup ? READY_PICKUP_ALERT_MINUTES : READY_DISPATCH_ALERT_MINUTES;
      return elapsedMinutes >= threshold
        ? {
            code: pickup ? 'READY_WAITING_PICKUP' : 'READY_WAITING_DISPATCH',
            label: formatSlaAlertLabel(
              input.modality === 'DINE_IN' ? 'Entrega na mesa' : pickup ? 'Retirada' : 'Despacho',
              elapsedMinutes,
              threshold,
            ),
            severity: critical(threshold) ? 'critical' : 'warning',
          }
        : null;
    }
    case 'OUT_FOR_DELIVERY': {
      const threshold = getOrderStageAlertThresholdMinutes(input, clockStart)!;
      return elapsedMinutes >= threshold
        ? {
            code: 'DELIVERY_OVERDUE',
            label: formatSlaAlertLabel('Entrega', elapsedMinutes, threshold),
            severity: critical(threshold) ? 'critical' : 'warning',
          }
        : null;
    }
    case 'DELIVERED':
    case 'CANCELLED':
      return null;
  }
}

function paymentAlert(input: OrderOperationalInput, now: Date): OrderOperationalAlert | null {
  if (input.status === 'DELIVERED' || input.status === 'CANCELLED') return null;
  if (input.paymentStatus === 'CUSTOMER_REPORTED_PAID') {
    return {
      code: 'PAYMENT_REVIEW_REQUIRED',
      label: 'Cliente informou o pagamento',
      severity: 'warning',
    };
  }
  const elapsed = minutesBetween(input.createdAt, now) ?? 0;
  if (
    input.paymentMethod === 'PIX' &&
    input.paymentStatus === 'PENDING' &&
    elapsed >= PAYMENT_ALERT_MINUTES
  ) {
    return {
      code: 'PAYMENT_OVERDUE',
      label: formatSlaAlertLabel('Pix', elapsed, PAYMENT_ALERT_MINUTES),
      severity: elapsed >= PAYMENT_ALERT_MINUTES * 2 ? 'critical' : 'warning',
    };
  }
  return null;
}

export function getOrderOperationalSnapshot(input: OrderOperationalInput, now = new Date()) {
  const stage = currentStage(input);
  const clockStart = operationalClockStart(input, stage.startedAt);
  const elapsedMinutes = clockStart > now ? 0 : (minutesBetween(clockStart, now) ?? 0);
  const end = input.deliveredAt ?? input.cancelledAt ?? now;
  const readyEnd = input.dispatchedAt ?? input.deliveredAt ?? input.cancelledAt ?? now;
  const alerts = [
    paymentAlert(input, now),
    operationalAlert(input, elapsedMinutes, clockStart),
  ].filter((alert): alert is OrderOperationalAlert => Boolean(alert));

  return {
    stageLabel: stage.label,
    // Para agendados, o relógio exibido no painel começa na janela de liberação.
    stageStartedAt: clockStart,
    elapsedMinutes,
    alerts,
    durations: {
      acceptanceMinutes: minutesBetween(
        input.operationalStartedAt ?? input.createdAt,
        input.acceptedAt ?? (input.status === 'PENDING' ? now : null),
      ),
      preparationMinutes: minutesBetween(
        input.preparingAt,
        input.readyAt ?? (input.status === 'PREPARING' ? now : null),
      ),
      readyMinutes: minutesBetween(input.readyAt, input.status === 'READY' ? now : readyEnd),
      deliveryMinutes: minutesBetween(
        input.dispatchedAt,
        input.deliveredAt ?? (input.status === 'OUT_FOR_DELIVERY' ? now : null),
      ),
      totalMinutes: minutesBetween(input.createdAt, end) ?? 0,
    } satisfies OrderStageDurations,
  };
}
