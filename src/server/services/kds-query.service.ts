import 'server-only';

import type { Prisma } from '@prisma/client';

import {
  getOrderStageAlertThresholdMinutes,
  operationalClockStart,
} from '@/domain/orders/order-operations';
import { getKdsLaneForStatus, isKdsOrderStatus } from '@/domain/orders/kds';
import { getDb } from '@/server/database/client';
import type {
  KdsCancelledOrderDTO,
  KdsLaneDTO,
  KdsOrderDTO,
  KdsOrderStatus,
  KdsSnapshotDTO,
} from '@/types/kds';
import { SCHEDULED_ORDER_RELEASE_LEAD_MINUTES } from '@/features/stores/scheduling';
import { KDS_ORDER_STATUSES } from '@/types/kds';

export const KDS_SNAPSHOT_LIMIT = 200;

/** Por quanto tempo um cancelamento ainda é avisado a uma tela que não o confirmou. */
const CANCELLED_NOTICE_MINUTES = 60;
const CANCELLED_NOTICE_LIMIT = 20;

const KDS_ORDER_SELECT = {
  id: true,
  orderNumber: true,
  modality: true,
  origin: true,
  diningTableLabelSnapshot: true,
  diningTableSession: {
    select: {
      status: true,
      diningTable: { select: { label: true } },
    },
  },
  status: true,
  version: true,
  statusChangedAt: true,
  acceptedAt: true,
  preparingAt: true,
  readyAt: true,
  scheduledFor: true,
  promisedFulfillmentMaxAt: true,
  notes: true,
  items: {
    orderBy: [{ position: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      productName: true,
      quantity: true,
      notes: true,
      offerGroup: { select: { id: true, nameSnapshot: true } },
      options: {
        orderBy: [{ groupPosition: 'asc' }, { position: 'asc' }, { id: 'asc' }],
        select: { id: true, optionName: true, groupName: true },
      },
    },
  },
} satisfies Prisma.OrderSelect;

type KdsOrderRow = Prisma.OrderGetPayload<{ select: typeof KDS_ORDER_SELECT }>;

export interface KdsQueryContext {
  tenantId: string;
  storeId: string;
  estimatedTimeMaxMinutes: number;
}

function emptyLanes(): Record<KdsLaneDTO['key'], KdsLaneDTO> {
  return {
    TODO: { key: 'TODO', items: [], total: 0 },
    MAKING: { key: 'MAKING', items: [], total: 0 },
    READY: { key: 'READY', items: [], total: 0 },
  };
}

export function allocateKdsSnapshotLimits(
  counts: Record<KdsOrderStatus, number>,
): Record<KdsOrderStatus, number> {
  const baseLimit = Math.floor(KDS_SNAPSHOT_LIMIT / KDS_ORDER_STATUSES.length);
  const limits: Record<KdsOrderStatus, number> = {
    CONFIRMED: Math.min(counts.CONFIRMED, baseLimit),
    PREPARING: Math.min(counts.PREPARING, baseLimit),
    READY: Math.min(counts.READY, baseLimit),
  };
  let remaining = KDS_SNAPSHOT_LIMIT - Object.values(limits).reduce((sum, value) => sum + value, 0);

  while (remaining > 0) {
    let allocated = false;
    for (const status of KDS_ORDER_STATUSES) {
      if (remaining === 0) break;
      if (limits[status] >= counts[status]) continue;
      limits[status] += 1;
      remaining -= 1;
      allocated = true;
    }
    if (!allocated) break;
  }

  return limits;
}

/**
 * Pedido agendado e só aceito fica fora da cozinha até faltar
 * SCHEDULED_ORDER_RELEASE_LEAD_MINUTES para o horário, como no quadro do painel.
 * Se alguém já começou o preparo, ele aparece normalmente.
 */
function releasedScheduledOrdersWhere(now: Date) {
  return {
    OR: [
      { status: { not: 'CONFIRMED' as const } },
      { scheduledFor: null },
      {
        scheduledFor: {
          lte: new Date(now.getTime() + SCHEDULED_ORDER_RELEASE_LEAD_MINUTES * 60_000),
        },
      },
    ],
  };
}

function tableLabel(row: KdsOrderRow) {
  return row.diningTableSession?.status === 'OPEN'
    ? row.diningTableSession.diningTable.label
    : row.diningTableLabelSnapshot;
}

function toItems(row: KdsOrderRow): KdsOrderDTO['items'] {
  return row.items.map((item) => ({
    id: item.id,
    productName: item.productName,
    quantity: item.quantity,
    notes: item.notes,
    offerGroup: item.offerGroup
      ? { id: item.offerGroup.id, name: item.offerGroup.nameSnapshot }
      : null,
    options: item.options.map((option) => ({
      id: option.id,
      name: option.optionName,
      groupName: option.groupName,
    })),
  }));
}

/** Cancelados que a cozinha chegou a ver: aceitos, já liberados e ainda não despachados. */
async function getRecentlyCancelled(
  context: KdsQueryContext,
  now: Date,
): Promise<KdsCancelledOrderDTO[]> {
  const rows = await getDb().order.findMany({
    where: {
      tenantId: context.tenantId,
      storeId: context.storeId,
      status: 'CANCELLED',
      statusChangedAt: { gte: new Date(now.getTime() - CANCELLED_NOTICE_MINUTES * 60_000) },
      acceptedAt: { not: null },
      dispatchedAt: null,
    },
    orderBy: [{ statusChangedAt: 'desc' }, { id: 'desc' }],
    take: CANCELLED_NOTICE_LIMIT,
    select: KDS_ORDER_SELECT,
  });
  return rows.flatMap((row): KdsCancelledOrderDTO[] => {
    if (!row.acceptedAt) return [];
    const startedAt =
      row.readyAt ??
      row.preparingAt ??
      operationalClockStart(
        { status: 'CONFIRMED', scheduledFor: row.scheduledFor },
        row.acceptedAt,
      );
    // Agendado cancelado antes de ser liberado nunca apareceu na cozinha.
    if (startedAt > row.statusChangedAt) return [];
    return [
      {
        id: row.id,
        orderNumber: row.orderNumber,
        modality: row.modality,
        diningTableLabel: tableLabel(row),
        lane: row.readyAt ? 'READY' : row.preparingAt ? 'MAKING' : 'TODO',
        stageStartedAt: startedAt.toISOString(),
        items: toItems(row),
      },
    ];
  });
}

export async function getKdsSnapshot(context: KdsQueryContext): Promise<KdsSnapshotDTO> {
  const database = getDb();
  const now = new Date();
  const releasedWhere = releasedScheduledOrdersWhere(now);
  const cancelledPromise = getRecentlyCancelled(context, now);
  const groupedCountsPromise = database.order.groupBy({
    by: ['status'],
    where: {
      tenantId: context.tenantId,
      storeId: context.storeId,
      status: { in: [...KDS_ORDER_STATUSES] },
      ...releasedWhere,
    },
    _count: { _all: true },
  });
  const [groupedCounts, cancelled] = await Promise.all([groupedCountsPromise, cancelledPromise]);
  const counts: Record<KdsOrderStatus, number> = { CONFIRMED: 0, PREPARING: 0, READY: 0 };
  for (const group of groupedCounts) {
    if (isKdsOrderStatus(group.status)) counts[group.status] = group._count._all;
  }
  const limits = allocateKdsSnapshotLimits(counts);
  const rowGroups = await Promise.all(
    KDS_ORDER_STATUSES.map((status) => {
      if (limits[status] === 0) return Promise.resolve([]);
      return database.order.findMany({
        where: {
          tenantId: context.tenantId,
          storeId: context.storeId,
          status,
          ...releasedWhere,
        },
        orderBy: [{ statusChangedAt: 'asc' }, { id: 'asc' }],
        take: limits[status],
        select: KDS_ORDER_SELECT,
      });
    }),
  );
  const rows = rowGroups.flat();

  const lanes = emptyLanes();
  for (const group of groupedCounts) {
    if (!isKdsOrderStatus(group.status)) continue;
    lanes[getKdsLaneForStatus(group.status)].total = group._count._all;
  }

  for (const row of rows) {
    if (!isKdsOrderStatus(row.status)) continue;
    const stageEnteredAt =
      row.status === 'CONFIRMED'
        ? (row.acceptedAt ?? row.statusChangedAt)
        : row.status === 'PREPARING'
          ? (row.preparingAt ?? row.statusChangedAt)
          : (row.readyAt ?? row.statusChangedAt);
    // Agendado só conta tempo a partir da liberação, como no quadro do painel.
    const stageStartedAt = operationalClockStart(row, stageEnteredAt);
    const threshold = getOrderStageAlertThresholdMinutes(
      {
        status: row.status,
        modality: row.modality,
        estimatedTimeMaxMinutes: context.estimatedTimeMaxMinutes,
        promisedFulfillmentMaxAt: row.promisedFulfillmentMaxAt,
      },
      stageStartedAt,
    );
    const order: KdsOrderDTO = {
      id: row.id,
      orderNumber: row.orderNumber,
      modality: row.modality,
      origin: row.origin,
      diningTableLabel: tableLabel(row),
      status: row.status,
      version: row.version,
      stageStartedAt: stageStartedAt.toISOString(),
      stageAlertThresholdMinutes: threshold ?? 1,
      scheduledFor: row.scheduledFor?.toISOString() ?? null,
      scheduledUntil: row.scheduledFor
        ? (row.promisedFulfillmentMaxAt?.toISOString() ?? null)
        : null,
      promisedUntil: row.promisedFulfillmentMaxAt?.toISOString() ?? null,
      notes: row.notes,
      items: toItems(row),
    };
    lanes[getKdsLaneForStatus(row.status)].items.push(order);
  }

  // O banco ordena pelo aceite; o agendado entra na fila pela hora em que foi liberado.
  lanes.TODO.items.sort(
    (left, right) =>
      new Date(left.stageStartedAt).getTime() - new Date(right.stageStartedAt).getTime() ||
      left.id.localeCompare(right.id),
  );

  const total = groupedCounts.reduce((sum, group) => sum + group._count._all, 0);
  return {
    lanes,
    cancelled,
    total,
    truncated: total > rows.length,
    estimatedTimeMaxMinutes: context.estimatedTimeMaxMinutes,
    updatedAt: new Date().toISOString(),
  };
}
