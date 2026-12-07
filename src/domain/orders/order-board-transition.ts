/**
 * Aplica no quadro de pedidos, na hora, uma mudança que o servidor acabou de
 * confirmar. Assim o lojista vê o card na etapa nova sem esperar a recarga
 * completa do quadro, que continua rodando em segundo plano e corrige qualquer
 * diferença (contadores, ordem, permissões).
 */
import type {
  OrderBoardItemDTO,
  OrderBoardLaneKey,
  OrderBoardSnapshotDTO,
  OrderBoardSummaryDTO,
  OrderQueueItemDTO,
} from '@/types/order-query';
import type { OrderStatus, PaymentStatus } from '@/types';

import { getOrderStageLabel } from './order-operations';
import { getNextOperationalAction, getOrderWorkflowLabel } from './order-workflow';

export const ORDER_BOARD_LANE_STATUSES: Record<OrderBoardLaneKey, readonly OrderStatus[]> = {
  NEW: ['PENDING'],
  PREPARATION: ['CONFIRMED', 'PREPARING'],
  READY_AND_DELIVERY: ['READY', 'OUT_FOR_DELIVERY'],
  FINISHED: ['DELIVERED', 'CANCELLED'],
};

/**
 * Pedido ativo parado há mais que isto sai das colunas e vai para "Pedidos
 * antigos sem conclusão": quase sempre foi entregue e ninguém concluiu.
 */
export const STALE_ACTIVE_ORDER_HOURS = 24;

const LANE_KEYS = Object.keys(ORDER_BOARD_LANE_STATUSES) as OrderBoardLaneKey[];

export function getOrderBoardLaneForStatus(status: OrderStatus): OrderBoardLaneKey | null {
  return LANE_KEYS.find((lane) => ORDER_BOARD_LANE_STATUSES[lane].includes(status)) ?? null;
}

export interface ConfirmedOrderTransition {
  orderId: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  version: number;
  /** Ausente quando só o pagamento mudou. */
  statusChangedAt?: string;
}

function nextActionLabelFor(item: OrderQueueItemDTO, transition: ConfirmedOrderTransition) {
  // Sem permissão para a etapa anterior, o card já não tinha botão: não inventa um.
  if (item.nextActionLabel === null) return null;
  if (transition.status === 'AWAITING_PAYMENT') return null;
  const action = getNextOperationalAction({
    status: transition.status,
    modality: item.modality,
    paymentMethod: item.paymentMethod,
    paymentStatus: transition.paymentStatus,
  });
  return action ? getOrderWorkflowLabel(action) : null;
}

/** Atualiza um card com a resposta do servidor. Ignora respostas mais antigas. */
export function applyTransitionToItem<T extends OrderQueueItemDTO>(
  item: T,
  transition: ConfirmedOrderTransition,
): T {
  if (item.id !== transition.orderId || transition.version <= item.version) return item;

  const statusChanged = transition.status !== item.status;
  const paid = transition.paymentStatus === 'PAID';
  const finished = transition.status === 'DELIVERED' || transition.status === 'CANCELLED';
  const stageAlerts = finished
    ? []
    : item.stageAlerts.filter((alert) =>
        alert.code.startsWith('PAYMENT_') ? !paid : !statusChanged,
      );

  return {
    ...item,
    status: transition.status,
    paymentStatus: transition.paymentStatus,
    version: transition.version,
    nextActionLabel: nextActionLabelFor(item, transition),
    stageAlerts,
    hasOperationalAlert: stageAlerts.length > 0,
    ...(statusChanged
      ? {
          stageLabel: getOrderStageLabel(transition.status, item.modality),
          stageElapsedMinutes: 0,
          // O limite depende da configuração da loja; a recarga traz o valor certo.
          stageAlertThresholdMinutes: null,
          ...(transition.statusChangedAt
            ? {
                statusChangedAt: transition.statusChangedAt,
                stageStartedAt: transition.statusChangedAt,
              }
            : {}),
        }
      : {}),
  };
}

const SUMMARY_FIELD: Partial<Record<OrderStatus, keyof OrderBoardSummaryDTO>> = {
  PENDING: 'newCount',
  CONFIRMED: 'preparingCount',
  PREPARING: 'preparingCount',
  READY: 'readyCount',
  OUT_FOR_DELIVERY: 'deliveryCount',
};

function insertionIndex(items: OrderBoardItemDTO[], order: OrderBoardItemDTO, lane: string) {
  // Mesma ordem do servidor: mais antigos primeiro; "Novos" pela mudança de status.
  const field = lane === 'NEW' ? 'statusChangedAt' : 'createdAt';
  const index = items.findIndex((item) => item[field] > order[field]);
  return index < 0 ? items.length : index;
}

export function applyConfirmedBoardTransition(
  snapshot: OrderBoardSnapshotDTO,
  transition: ConfirmedOrderTransition,
): OrderBoardSnapshotDTO {
  let sourceLane: OrderBoardLaneKey | null = null;
  let previous: OrderBoardItemDTO | null = null;
  for (const lane of LANE_KEYS) {
    const found = snapshot.lanes[lane]?.items.find((item) => item.id === transition.orderId);
    if (found) {
      sourceLane = lane;
      previous = found;
      break;
    }
  }

  const scheduledItems = snapshot.scheduled?.items;
  const scheduledMatch = scheduledItems?.some((item) => item.id === transition.orderId);
  const scheduled =
    snapshot.scheduled && scheduledMatch
      ? {
          ...snapshot.scheduled,
          items: snapshot.scheduled.items.map((item) => applyTransitionToItem(item, transition)),
        }
      : snapshot.scheduled;

  if (!previous || !sourceLane) {
    const staleOrder = snapshot.stale?.items.find((item) => item.id === transition.orderId);
    if (snapshot.stale && staleOrder) {
      return moveStaleOrder(snapshot, snapshot.stale, staleOrder, transition, scheduled);
    }
    return scheduled === snapshot.scheduled ? snapshot : { ...snapshot, scheduled };
  }

  const updated = applyTransitionToItem(previous, transition);
  if (updated === previous) return snapshot;

  const targetLane = getOrderBoardLaneForStatus(updated.status);
  const lanes = { ...snapshot.lanes };
  const summary = { ...snapshot.summary };

  if (targetLane === sourceLane) {
    lanes[sourceLane] = {
      ...lanes[sourceLane],
      items: lanes[sourceLane].items.map((item) => (item.id === updated.id ? updated : item)),
    };
  } else {
    lanes[sourceLane] = {
      ...lanes[sourceLane],
      items: lanes[sourceLane].items.filter((item) => item.id !== updated.id),
      total: Math.max(0, lanes[sourceLane].total - 1),
    };
    // Concluídos e cancelados podem estar fora do filtro do quadro: a recarga decide.
    if (targetLane && targetLane !== 'FINISHED' && lanes[targetLane]) {
      const items = [...lanes[targetLane].items];
      items.splice(insertionIndex(items, updated, targetLane), 0, updated);
      lanes[targetLane] = { ...lanes[targetLane], items, total: lanes[targetLane].total + 1 };
    }
  }

  const fromField = SUMMARY_FIELD[previous.status];
  const toField = SUMMARY_FIELD[updated.status];
  if (fromField !== toField) {
    if (fromField) summary[fromField] = Math.max(0, summary[fromField] - 1);
    if (toField) summary[toField] += 1;
  }
  if (previous.hasOperationalAlert && !updated.hasOperationalAlert) {
    summary.delayedCount = Math.max(0, summary.delayedCount - 1);
  }

  return { ...snapshot, summary, lanes, scheduled };
}

/**
 * Pedido antigo que recebeu uma ação deixa de estar parado: sai da seção de
 * antigos e entra na coluna da etapa nova (antes não contava nos contadores).
 */
function moveStaleOrder(
  snapshot: OrderBoardSnapshotDTO,
  stale: NonNullable<OrderBoardSnapshotDTO['stale']>,
  previous: OrderBoardItemDTO,
  transition: ConfirmedOrderTransition,
  scheduled: OrderBoardSnapshotDTO['scheduled'],
): OrderBoardSnapshotDTO {
  const updated = applyTransitionToItem(previous, transition);
  if (updated === previous) return snapshot;

  const statusChanged = updated.status !== previous.status;
  if (!statusChanged) {
    return {
      ...snapshot,
      scheduled,
      stale: {
        ...stale,
        items: stale.items.map((item) => (item.id === updated.id ? updated : item)),
      },
    };
  }

  const lanes = { ...snapshot.lanes };
  const summary = { ...snapshot.summary };
  const targetLane = getOrderBoardLaneForStatus(updated.status);
  if (targetLane && targetLane !== 'FINISHED' && lanes[targetLane]) {
    const items = [...lanes[targetLane].items];
    items.splice(insertionIndex(items, updated, targetLane), 0, updated);
    lanes[targetLane] = { ...lanes[targetLane], items, total: lanes[targetLane].total + 1 };
    const toField = SUMMARY_FIELD[updated.status];
    if (toField) summary[toField] += 1;
  }

  return {
    ...snapshot,
    summary,
    lanes,
    scheduled,
    stale: {
      ...stale,
      items: stale.items.filter((item) => item.id !== updated.id),
      total: Math.max(0, stale.total - 1),
    },
  };
}
