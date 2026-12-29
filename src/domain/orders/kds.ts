import { getOrderStageAlertThresholdMinutes } from '@/domain/orders/order-operations';
import type {
  KdsCancelledOrderDTO,
  KdsLaneKey,
  KdsOrderDTO,
  KdsOrderStatus,
  KdsSnapshotDTO,
  KdsUrgency,
} from '@/types/kds';
import { KDS_ORDER_STATUSES } from '@/types/kds';

export const KDS_LANES: readonly KdsLaneKey[] = ['TODO', 'MAKING', 'READY'];

export function isKdsOrderStatus(status: string): status is KdsOrderStatus {
  return (KDS_ORDER_STATUSES as readonly string[]).includes(status);
}

export function getKdsLaneForStatus(status: KdsOrderStatus): KdsLaneKey {
  switch (status) {
    case 'CONFIRMED':
      return 'TODO';
    case 'PREPARING':
      return 'MAKING';
    case 'READY':
      return 'READY';
  }
}

export function getKdsElapsedSeconds(startedAt: string | Date, nowMs = Date.now()): number {
  const startedAtMs = new Date(startedAt).getTime();
  if (!Number.isFinite(startedAtMs)) return 0;
  return Math.max(0, Math.floor((nowMs - startedAtMs) / 1_000));
}

export function getKdsUrgency(elapsedSeconds: number, thresholdMinutes: number): KdsUrgency {
  const thresholdSeconds = Math.max(1, Math.floor(thresholdMinutes)) * 60;
  if (elapsedSeconds >= thresholdSeconds * 2) return 'CRITICAL';
  if (elapsedSeconds >= thresholdSeconds) return 'WARNING';
  return 'NORMAL';
}

/** Levar o prato à mesa é tarefa do salão: o pedido pronto não é atraso da cozinha. */
export function getKdsOrderUrgency(
  order: Pick<KdsOrderDTO, 'modality' | 'status' | 'stageStartedAt' | 'stageAlertThresholdMinutes'>,
  nowMs: number,
): KdsUrgency {
  if (order.status === 'READY' && order.modality === 'DINE_IN') return 'NORMAL';
  return getKdsUrgency(
    getKdsElapsedSeconds(order.stageStartedAt, nowMs),
    order.stageAlertThresholdMinutes,
  );
}

export type KdsLaneEntry =
  { kind: 'order'; order: KdsOrderDTO } | { kind: 'cancelled'; order: KdsCancelledOrderDTO };

/**
 * Cartões de uma etapa na ordem da tela. O cancelado fica onde o pedido estava, para os
 * outros não mudarem de lugar sob o dedo; em Prontos, as mesas vão depois do que vai sair.
 */
export function getKdsLaneEntries(
  snapshot: KdsSnapshotDTO,
  lane: KdsLaneKey,
  isAcknowledged: (orderId: string) => boolean,
): KdsLaneEntry[] {
  const isTable = (entry: KdsLaneEntry) =>
    lane === 'READY' && entry.order.modality === 'DINE_IN' ? 1 : 0;
  return [
    ...snapshot.lanes[lane].items.map((order) => ({ kind: 'order' as const, order })),
    ...snapshot.cancelled
      .filter((order) => order.lane === lane && !isAcknowledged(order.id))
      .map((order) => ({ kind: 'cancelled' as const, order })),
  ].sort(
    (left, right) =>
      isTable(left) - isTable(right) ||
      new Date(left.order.stageStartedAt).getTime() -
        new Date(right.order.stageStartedAt).getTime() ||
      left.order.id.localeCompare(right.order.id),
  );
}

/** `04:19` até uma hora; depois `1h44` e, a partir de um dia, `2d 5h`. */
export function formatKdsElapsed(elapsedSeconds: number): string {
  const normalized = Math.max(0, Math.floor(elapsedSeconds));
  const minutes = Math.floor(normalized / 60);
  const pad = (value: number) => value.toString().padStart(2, '0');
  if (minutes < 60) return `${pad(minutes)}:${pad(normalized % 60)}`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h${pad(minutes % 60)}`;
  return `${Math.floor(hours / 24)}d ${hours % 24}h`;
}

export function formatKdsElapsedAccessible(elapsedSeconds: number): string {
  const normalized = Math.max(0, Math.floor(elapsedSeconds));
  const unit = (value: number, one: string, many: string) => `${value} ${value === 1 ? one : many}`;
  const minutes = Math.floor(normalized / 60);
  const hours = Math.floor(minutes / 60);
  if (hours >= 24) {
    return `${unit(Math.floor(hours / 24), 'dia', 'dias')} e ${unit(hours % 24, 'hora', 'horas')}`;
  }
  if (hours > 0) {
    return `${unit(hours, 'hora', 'horas')} e ${unit(minutes % 60, 'minuto', 'minutos')}`;
  }
  return `${unit(minutes, 'minuto', 'minutos')} e ${unit(normalized % 60, 'segundo', 'segundos')}`;
}

export function getKdsStageAccessibleLabel(status: KdsOrderStatus): string {
  switch (status) {
    case 'CONFIRMED':
      return 'Aguardando início há';
    case 'PREPARING':
      return 'Em preparo há';
    case 'READY':
      return 'Pronto há';
  }
}

export function getKdsUrgencyLabel(
  { status, modality }: Pick<KdsOrderDTO, 'status' | 'modality'>,
  urgency: KdsUrgency,
): string | null {
  if (urgency === 'NORMAL') return null;
  if (status === 'READY') {
    return modality === 'DELIVERY' ? 'Aguardando saída' : 'Aguardando retirada';
  }
  if (urgency === 'WARNING') return 'Atenção';
  return status === 'CONFIRMED' ? 'Prioridade alta' : 'Passou do tempo';
}

export function applyConfirmedKdsTransition(
  snapshot: KdsSnapshotDTO,
  input: {
    orderId: string;
    status: string;
    version: number;
    statusChangedAt: string;
  },
): KdsSnapshotDTO {
  const lanes = {
    TODO: { ...snapshot.lanes.TODO, items: [...snapshot.lanes.TODO.items] },
    MAKING: { ...snapshot.lanes.MAKING, items: [...snapshot.lanes.MAKING.items] },
    READY: { ...snapshot.lanes.READY, items: [...snapshot.lanes.READY.items] },
  };
  let currentOrder = null as (typeof lanes.TODO.items)[number] | null;
  let currentLane = null as KdsLaneKey | null;

  for (const lane of KDS_LANES) {
    const index = lanes[lane].items.findIndex((order) => order.id === input.orderId);
    if (index < 0) continue;
    currentOrder = lanes[lane].items[index];
    currentLane = lane;
    lanes[lane].items.splice(index, 1);
    lanes[lane].total = Math.max(0, lanes[lane].total - 1);
    break;
  }

  if (!currentOrder || !currentLane) return snapshot;
  if (!isKdsOrderStatus(input.status)) {
    return {
      ...snapshot,
      lanes,
      total: Math.max(0, snapshot.total - 1),
      updatedAt: input.statusChangedAt,
    };
  }

  const targetLane = getKdsLaneForStatus(input.status);
  const threshold = getOrderStageAlertThresholdMinutes(
    {
      status: input.status,
      modality: currentOrder.modality,
      estimatedTimeMaxMinutes: snapshot.estimatedTimeMaxMinutes,
      promisedFulfillmentMaxAt: currentOrder.promisedUntil
        ? new Date(currentOrder.promisedUntil)
        : null,
    },
    new Date(input.statusChangedAt),
  );
  lanes[targetLane].items.push({
    ...currentOrder,
    status: input.status,
    version: input.version,
    stageStartedAt: input.statusChangedAt,
    stageAlertThresholdMinutes: threshold ?? currentOrder.stageAlertThresholdMinutes,
  });
  lanes[targetLane].items.sort(
    (left, right) =>
      new Date(left.stageStartedAt).getTime() - new Date(right.stageStartedAt).getTime() ||
      left.id.localeCompare(right.id),
  );
  lanes[targetLane].total += 1;

  return { ...snapshot, lanes, updatedAt: input.statusChangedAt };
}
