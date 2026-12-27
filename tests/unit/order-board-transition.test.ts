import { describe, expect, it } from 'vitest';

import {
  applyConfirmedBoardTransition,
  applyTransitionToItem,
  getOrderBoardLaneForStatus,
} from '@/domain/orders/order-board-transition';
import type { OrderBoardItemDTO, OrderBoardSnapshotDTO } from '@/types/order-query';

function item(overrides: Partial<OrderBoardItemDTO> = {}): OrderBoardItemDTO {
  return {
    id: 'order-a',
    orderNumber: 61,
    customerDisplayName: 'Cliente',
    modality: 'DELIVERY',
    diningTableLabel: null,
    paymentMethod: 'CASH',
    paymentStatus: 'PENDING',
    status: 'PREPARING',
    total: 3990,
    itemCount: 2,
    createdAt: '2026-12-07T10:00:00.000Z',
    statusChangedAt: '2026-12-07T10:05:00.000Z',
    stageStartedAt: '2026-12-07T10:05:00.000Z',
    stageElapsedMinutes: 12,
    stageAlertThresholdMinutes: 10,
    stageLabel: 'Em preparo',
    stageAlerts: [{ code: 'PREPARATION_OVERDUE', label: 'Preparo atrasado', severity: 'warning' }],
    nextActionLabel: 'Marcar como pronto',
    version: 3,
    hasCustomerNotes: false,
    hasOperationalAlert: true,
    itemPreview: [],
    promisedFulfillmentMinAt: null,
    promisedFulfillmentMaxAt: null,
    ...overrides,
  };
}

function board(lanes: Partial<Record<keyof OrderBoardSnapshotDTO['lanes'], OrderBoardItemDTO[]>>) {
  const lane = (key: keyof OrderBoardSnapshotDTO['lanes']) => ({
    key,
    items: lanes[key] ?? [],
    total: lanes[key]?.length ?? 0,
    nextCursor: null,
  });
  return {
    summary: { newCount: 0, preparingCount: 1, readyCount: 1, deliveryCount: 0, delayedCount: 1 },
    lanes: {
      NEW: lane('NEW'),
      PREPARATION: lane('PREPARATION'),
      READY_AND_DELIVERY: lane('READY_AND_DELIVERY'),
      FINISHED: lane('FINISHED'),
    },
    operationalSla: { enabled: false, enabledAt: null, warningMinutes: 2, criticalMinutes: 4 },
  } satisfies OrderBoardSnapshotDTO;
}

const ready = {
  orderId: 'order-a',
  status: 'READY' as const,
  paymentStatus: 'PENDING' as const,
  version: 4,
  statusChangedAt: '2026-12-07T10:20:00.000Z',
};

describe('transição confirmada no quadro de pedidos', () => {
  it('mapeia cada status para a sua coluna', () => {
    expect(getOrderBoardLaneForStatus('PENDING')).toBe('NEW');
    expect(getOrderBoardLaneForStatus('CONFIRMED')).toBe('PREPARATION');
    expect(getOrderBoardLaneForStatus('OUT_FOR_DELIVERY')).toBe('READY_AND_DELIVERY');
    expect(getOrderBoardLaneForStatus('DELIVERED')).toBe('FINISHED');
  });

  it('move o card para a nova coluna na ordem do servidor e ajusta os contadores', () => {
    const older = item({ id: 'order-old', createdAt: '2026-12-07T09:00:00.000Z', status: 'READY' });
    const newer = item({ id: 'order-new', createdAt: '2026-12-07T11:00:00.000Z', status: 'READY' });
    const result = applyConfirmedBoardTransition(
      board({ PREPARATION: [item()], READY_AND_DELIVERY: [older, newer] }),
      ready,
    );

    expect(result.lanes.PREPARATION.items).toHaveLength(0);
    expect(result.lanes.PREPARATION.total).toBe(0);
    expect(result.lanes.READY_AND_DELIVERY.items.map((order) => order.id)).toEqual([
      'order-old',
      'order-a',
      'order-new',
    ]);
    expect(result.lanes.READY_AND_DELIVERY.total).toBe(3);
    expect(result.summary).toMatchObject({ preparingCount: 0, readyCount: 2, delayedCount: 1 });
    expect(result.lanes.READY_AND_DELIVERY.items[1]).toMatchObject({
      status: 'READY',
      version: 4,
      stageLabel: 'Aguardando despacho',
      stageStartedAt: '2026-12-07T10:20:00.000Z',
      stageElapsedMinutes: 0,
      stageAlertThresholdMinutes: null,
      stageAlerts: [],
      hasOperationalAlert: false,
      nextActionLabel: 'Despachar para entrega',
    });
  });

  it('tira do quadro ativo o pedido concluído e deixa a coluna de finalizados para a recarga', () => {
    const result = applyConfirmedBoardTransition(
      board({ READY_AND_DELIVERY: [item({ status: 'OUT_FOR_DELIVERY' })] }),
      { ...ready, status: 'DELIVERED', paymentStatus: 'PAID' },
    );

    expect(result.lanes.READY_AND_DELIVERY.items).toHaveLength(0);
    expect(result.lanes.FINISHED.items).toHaveLength(0);
  });

  it('só a conclusão tira o pedido da conta de atrasados, e só se ele estava nela', () => {
    const deliver = { ...ready, status: 'DELIVERED' as const, paymentStatus: 'PAID' as const };
    const delayed = (promisedFulfillmentMaxAt: string) =>
      applyConfirmedBoardTransition(
        board({
          READY_AND_DELIVERY: [item({ status: 'OUT_FOR_DELIVERY', promisedFulfillmentMaxAt })],
        }),
        deliver,
      ).summary.delayedCount;
    expect(delayed('2020-01-01T00:00:00.000Z')).toBe(0);
    expect(delayed('2999-01-01T00:00:00.000Z')).toBe(1);
  });

  it('ignora resposta mais antiga do que o card já exibido', () => {
    const current = item({ version: 5 });
    expect(applyTransitionToItem(current, ready)).toBe(current);
    const snapshot = board({ PREPARATION: [current] });
    expect(applyConfirmedBoardTransition(snapshot, ready)).toBe(snapshot);
  });

  it('não cria botão quando o card não tinha ação liberada para a equipe', () => {
    const updated = applyTransitionToItem(item({ nextActionLabel: null }), ready);
    expect(updated.nextActionLabel).toBeNull();
  });

  it('só remove o alerta de pagamento quando o pagamento é confirmado', () => {
    const pix = item({
      status: 'OUT_FOR_DELIVERY',
      paymentMethod: 'PIX',
      stageAlerts: [{ code: 'PAYMENT_OVERDUE', label: 'Pix atrasado', severity: 'warning' }],
    });
    const paid = applyTransitionToItem(pix, {
      orderId: 'order-a',
      status: 'OUT_FOR_DELIVERY',
      paymentStatus: 'PAID',
      version: 4,
    });

    expect(paid.stageAlerts).toEqual([]);
    expect(paid.stageStartedAt).toBe(pix.stageStartedAt);
    expect(paid.nextActionLabel).toBe('Concluir entrega');
  });
});

describe('pedidos antigos sem conclusão', () => {
  const staleReady = item({
    id: 'order-stale',
    status: 'READY',
    createdAt: '2026-12-01T10:00:00.000Z',
    statusChangedAt: '2026-12-01T10:30:00.000Z',
    nextActionLabel: 'Concluir entrega',
    stageAlerts: [],
    hasOperationalAlert: false,
  });
  function withStale(items: OrderBoardItemDTO[]) {
    return { ...board({}), stale: { items, total: items.length + 3 } };
  }

  it('concluído sai da seção sem entrar nos contadores do dia', () => {
    const snapshot = withStale([staleReady]);
    const result = applyConfirmedBoardTransition(snapshot, {
      orderId: 'order-stale',
      status: 'DELIVERED',
      paymentStatus: 'PAID',
      version: 4,
      statusChangedAt: '2026-12-07T12:00:00.000Z',
    });
    expect(result.stale?.items).toEqual([]);
    expect(result.stale?.total).toBe(3);
    expect(result.summary).toEqual(snapshot.summary);
    expect(result.lanes.FINISHED.items).toEqual([]);
  });

  it('movido para outra etapa continua nos antigos, sem voltar para as colunas', () => {
    const result = applyConfirmedBoardTransition(withStale([staleReady]), {
      orderId: 'order-stale',
      status: 'OUT_FOR_DELIVERY',
      paymentStatus: 'PENDING',
      version: 4,
      statusChangedAt: '2026-12-07T12:00:00.000Z',
    });
    expect(result.stale?.total).toBe(4);
    expect(result.stale?.items[0]).toMatchObject({ id: 'order-stale', status: 'OUT_FOR_DELIVERY' });
    expect(result.lanes.READY_AND_DELIVERY.items).toEqual([]);
    expect(result.summary.deliveryCount).toBe(0);
  });

  it('só o pagamento mudou: fica na seção com o card atualizado', () => {
    const result = applyConfirmedBoardTransition(withStale([staleReady]), {
      orderId: 'order-stale',
      status: 'READY',
      paymentStatus: 'PAID',
      version: 4,
    });
    expect(result.stale?.items[0]?.paymentStatus).toBe('PAID');
    expect(result.stale?.total).toBe(4);
  });

  it('resposta antiga não mexe na seção', () => {
    const snapshot = withStale([staleReady]);
    expect(
      applyConfirmedBoardTransition(snapshot, { ...ready, orderId: 'order-stale', version: 2 }),
    ).toBe(snapshot);
  });
});
