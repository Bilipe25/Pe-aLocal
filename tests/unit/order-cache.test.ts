import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';

import { orderQueryKeys } from '@/lib/query/keys/orders';
import { applyConfirmedOrderTransition, isOrderVersionOnBoard } from '@/lib/query/order-cache';
import type { OrderBoardItemDTO, OrderBoardSnapshotDTO } from '@/types/order-query';

const order: OrderBoardItemDTO = {
  id: 'order-a',
  orderNumber: 62,
  customerDisplayName: 'Cliente',
  modality: 'DELIVERY',
  diningTableLabel: null,
  paymentMethod: 'CASH',
  paymentStatus: 'PENDING',
  status: 'PENDING',
  total: 3490,
  changeFor: 5000,
  itemCount: 1,
  createdAt: '2026-12-07T11:00:00.000Z',
  statusChangedAt: '2026-12-07T11:00:00.000Z',
  stageStartedAt: '2026-12-07T11:00:00.000Z',
  stageLabel: 'Aguardando aceite',
  stageAlerts: [],
  nextActionLabel: 'Aceitar pedido',
  version: 1,
  hasCustomerNotes: false,
  hasOperationalAlert: false,
  itemPreview: [],
  promisedFulfillmentMinAt: null,
  promisedFulfillmentMaxAt: null,
};

function boardWith(items: OrderBoardItemDTO[]): OrderBoardSnapshotDTO {
  const empty = { items: [], total: 0, nextCursor: null };
  return {
    summary: { newCount: 1, preparingCount: 0, readyCount: 0, deliveryCount: 0, delayedCount: 0 },
    lanes: {
      NEW: { key: 'NEW', items, total: items.length, nextCursor: null },
      PREPARATION: { key: 'PREPARATION', ...empty },
      READY_AND_DELIVERY: { key: 'READY_AND_DELIVERY', ...empty },
      FINISHED: { key: 'FINISHED', ...empty },
    },
    operationalSla: { enabled: false, enabledAt: null, warningMinutes: 2, criticalMinutes: 4 },
  };
}

describe('cache do quadro de pedidos', () => {
  it('reconhece o evento em tempo real de uma mudança já aplicada neste aparelho', () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(
      orderQueryKeys.board('store-a', 'user-a:OWNER', { localDate: '2026-12-07' }),
      boardWith([order]),
    );

    expect(isOrderVersionOnBoard(queryClient, 'store-a', 'order-a', 2)).toBe(false);

    applyConfirmedOrderTransition(queryClient, 'store-a', {
      orderId: 'order-a',
      status: 'CONFIRMED',
      paymentStatus: 'PENDING',
      version: 2,
      statusChangedAt: '2026-12-07T11:02:00.000Z',
    });

    expect(isOrderVersionOnBoard(queryClient, 'store-a', 'order-a', 2)).toBe(true);
    expect(isOrderVersionOnBoard(queryClient, 'store-a', 'order-a', 3)).toBe(false);
    expect(isOrderVersionOnBoard(queryClient, 'store-a', 'order-a', undefined)).toBe(false);
    expect(isOrderVersionOnBoard(queryClient, 'store-b', 'order-a', 2)).toBe(false);
  });

  it('não deixa uma consulta antiga, ainda em andamento, desfazer a mudança confirmada', async () => {
    const queryClient = new QueryClient();
    const key = orderQueryKeys.board('store-a', 'user-a:OWNER', { localDate: '2026-12-07' });
    queryClient.setQueryData(key, boardWith([order]));
    let resolveStale: (value: OrderBoardSnapshotDTO) => void = () => undefined;
    const staleFetch = queryClient
      .fetchQuery({
        queryKey: key,
        queryFn: () => new Promise<OrderBoardSnapshotDTO>((resolve) => (resolveStale = resolve)),
        staleTime: 0,
      })
      .catch(() => undefined);

    applyConfirmedOrderTransition(queryClient, 'store-a', {
      orderId: 'order-a',
      status: 'CONFIRMED',
      paymentStatus: 'PENDING',
      version: 2,
      statusChangedAt: '2026-12-07T11:02:00.000Z',
    });
    resolveStale(boardWith([order]));
    await staleFetch;

    const board = queryClient.getQueryData<OrderBoardSnapshotDTO>(key);
    expect(board?.lanes.NEW.items).toHaveLength(0);
    expect(board?.lanes.PREPARATION.items[0]).toMatchObject({ id: 'order-a', version: 2 });
  });
});
