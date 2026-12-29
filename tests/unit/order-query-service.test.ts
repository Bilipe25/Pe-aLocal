import { beforeEach, describe, expect, it, vi } from 'vitest';

import { decodeOrderCursor, encodeOrderCursor } from '@/lib/orders/cursor';
import {
  getDailyOrderMetrics,
  getActiveOrderCounts,
  getOrderBoardLane,
  getOrderBoardBootstrap,
  getOrderBoardSnapshot,
  getOrderBoardTemporalSummary,
  getOrderDetails,
  getOrderHistory,
  getOrderNotificationSignals,
  getOrderQueue,
  getStaleOrders,
  type OrderQueryContext,
} from '@/server/services/order-query.service';

const mocks = vi.hoisted(() => ({
  orderFindMany: vi.fn(),
  orderFindFirst: vi.fn(),
  orderCount: vi.fn(),
  orderGroupBy: vi.fn(),
  orderAggregate: vi.fn(),
  historyFindMany: vi.fn(),
  auditFindMany: vi.fn(),
  paymentHistoryFindMany: vi.fn(),
  storeFindFirst: vi.fn(),
  queryRaw: vi.fn(),
  transaction: vi.fn(),
}));

vi.mock('@/server/database/client', () => {
  const database = {
    order: {
      findMany: mocks.orderFindMany,
      findFirst: mocks.orderFindFirst,
      count: mocks.orderCount,
      groupBy: mocks.orderGroupBy,
      aggregate: mocks.orderAggregate,
    },
    store: { findFirst: mocks.storeFindFirst },
    orderStatusHistory: { findMany: mocks.historyFindMany },
    auditLog: {
      findMany: mocks.auditFindMany,
    },
    paymentStatusHistory: { findMany: mocks.paymentHistoryFindMany },
    $queryRaw: mocks.queryRaw,
  };
  mocks.transaction.mockImplementation((operation: (client: typeof database) => Promise<unknown>) =>
    operation(database),
  );
  return {
    getDb: () => ({ ...database, $transaction: mocks.transaction }),
  };
});

const context: OrderQueryContext = {
  tenantId: 'tenant-a',
  storeId: 'store-a',
  timeZone: 'America/Fortaleza',
  userId: 'user-a',
  tenantRole: 'ATTENDANT',
  permissionOverrides: {},
  estimatedTimeMaxMinutes: 50,
};

function queueOrder(id: string, createdAt: string) {
  return {
    id,
    orderNumber: Number(id.slice(-1)) || 1,
    customerName: 'Cliente',
    modality: 'PICKUP',
    paymentMethod: 'PIX',
    paymentStatus: 'PENDING',
    status: 'PENDING',
    total: 2500,
    createdAt: new Date(createdAt),
    statusChangedAt: new Date(createdAt),
    acceptedAt: null,
    preparingAt: null,
    readyAt: null,
    dispatchedAt: null,
    deliveredAt: null,
    cancelledAt: null,
    promisedFulfillmentMinAt: new Date('2026-07-21T13:30:00.000Z'),
    promisedFulfillmentMaxAt: new Date('2026-07-21T14:00:00.000Z'),
    version: 0,
    notes: null,
    _count: { items: 2 },
    items: [],
  };
}

function historyEntry(id = 'history-a') {
  return {
    id,
    fromStatus: 'PREPARING',
    toStatus: 'READY',
    actorNameSnapshot: 'Atendente',
    changedById: 'user-a',
    source: 'DASHBOARD',
    reasonCode: null,
    note: null,
    isUndo: false,
    versionFrom: 2,
    versionTo: 3,
    createdAt: new Date(),
  };
}

function boardGroup(
  status: string,
  count: number,
  modality = 'DELIVERY',
  paymentStatus = 'PENDING',
) {
  return { status, modality, paymentStatus, _count: { _all: count } };
}

type FindManyArgs = {
  where: { id?: { in: string[] }; AND?: unknown[] };
  select: Record<string, unknown>;
};
const isDetailsQuery = ({ where }: FindManyArgs) => Boolean(where.id);

describe('OrderQueryService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.auditFindMany.mockResolvedValue([]);
    mocks.paymentHistoryFindMany.mockResolvedValue([]);
    mocks.queryRaw.mockResolvedValue([{ watermark: new Date('2026-07-21T12:00:00.000Z') }]);
    mocks.orderAggregate.mockResolvedValue({ _sum: { total: 0 } });
    mocks.storeFindFirst.mockResolvedValue({
      timeZone: 'America/Fortaleza',
      openingHours: [],
      scheduleExceptions: [],
    });
  });

  it('retorna DTO resumido, limite e cursor estável sem PII', async () => {
    mocks.orderFindMany.mockResolvedValue([
      queueOrder('order-2', '2026-07-21T13:00:00.000Z'),
      queueOrder('order-1', '2026-07-21T12:00:00.000Z'),
    ]);
    mocks.orderCount.mockResolvedValue(501);

    const result = await getOrderQueue(context, { date: '2026-07-21', pageSize: 1 });

    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toEqual(
      expect.objectContaining({ itemCount: 2, customerDisplayName: 'Cliente' }),
    );
    expect(result.items[0]).not.toHaveProperty('customerPhone');
    expect(result.items[0]).not.toHaveProperty('deliveryAddress');
    expect(result.hasAbnormalActiveVolume).toBe(true);
    expect(result.nextCursor).not.toBeNull();
    expect(decodeOrderCursor(result.nextCursor!)).toEqual({
      createdAt: new Date('2026-07-21T13:00:00.000Z'),
      id: 'order-2',
    });
    expect(mocks.orderFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        take: 2,
        where: expect.objectContaining({ tenantId: 'tenant-a', storeId: 'store-a' }),
      }),
    );
  });

  it('conta cada filtro rápido com os outros filtros ligados', async () => {
    mocks.orderGroupBy.mockImplementation(({ by }: { by: string[] }) =>
      Promise.resolve(
        by.includes('modality')
          ? [
              boardGroup('PENDING', 2, 'DELIVERY', 'PENDING'),
              boardGroup('READY', 3, 'DELIVERY', 'PAID'),
              boardGroup('READY', 4, 'PICKUP', 'CUSTOMER_REPORTED_PAID'),
              boardGroup('PREPARING', 5, 'DINE_IN', 'PENDING'),
            ]
          : [],
      ),
    );
    mocks.orderCount.mockResolvedValue(0);
    mocks.orderFindMany.mockResolvedValue([]);
    const snapshot = (filters: object) =>
      getOrderBoardSnapshot(context, { localDate: '2026-07-21', ...filters });
    const counts = async (filters: object) => (await snapshot(filters)).filterCounts;

    expect(await counts({})).toEqual({ all: 14, delivery: 5, pickup: 4, toCollect: 11 });
    expect(await counts({ modality: 'DELIVERY' })).toEqual({
      all: 14,
      delivery: 5,
      pickup: 4,
      toCollect: 2,
    });
    expect(await counts({ paymentStatus: 'TO_COLLECT' })).toEqual({
      all: 14,
      delivery: 2,
      pickup: 4,
      toCollect: 11,
    });
    // Resumo e colunas saem da mesma contagem, já com os filtros aplicados.
    const pickup = await snapshot({ modality: 'PICKUP', paymentStatus: 'TO_COLLECT' });
    expect(pickup.summary).toMatchObject({ newCount: 0, preparingCount: 0, readyCount: 4 });
    expect(pickup.lanes.READY_AND_DELIVERY.total).toBe(4);
    // Com um estado escolhido, os números dos filtros só olham para ele.
    expect(await counts({ statuses: ['READY'] })).toEqual({
      all: 7,
      delivery: 3,
      pickup: 4,
      toCollect: 4,
    });
    const grouped = mocks.orderGroupBy.mock.calls
      .map(([input]) => input)
      .filter((input) => input.by.includes('modality'));
    for (const input of grouped) {
      expect(input.where).toMatchObject({ tenantId: 'tenant-a', storeId: 'store-a' });
      expect(input.where.modality).toBeUndefined();
      expect(input.where.paymentStatus).toBeUndefined();
    }
    mocks.orderGroupBy.mockReset();
  });

  it('monta o board com totais exatos, quatro colunas e dez itens iniciais', async () => {
    mocks.orderGroupBy
      .mockResolvedValueOnce([
        boardGroup('PENDING', 9),
        boardGroup('PENDING', 2, 'PICKUP', 'PAID'),
        boardGroup('CONFIRMED', 3),
        boardGroup('PREPARING', 4),
        boardGroup('READY', 5),
        boardGroup('OUT_FOR_DELIVERY', 6),
      ])
      .mockResolvedValueOnce([
        { status: 'DELIVERED', _count: { _all: 7 } },
        { status: 'CANCELLED', _count: { _all: 1 } },
      ]);
    mocks.orderCount.mockResolvedValue(3);
    const newOrder = {
      ...queueOrder('order-1', '2026-07-21T12:00:00.000Z'),
      items: [
        {
          id: 'item-a',
          productName: 'X-Burguer',
          quantity: 2,
          notes: 'Sem cebola',
          options: [{ optionName: 'Bacon' }],
        },
        { id: 'item-b', productName: 'Batata', quantity: 1, notes: null, options: [] },
        { id: 'item-c', productName: 'Refrigerante', quantity: 1, notes: null, options: [] },
        { id: 'item-d', productName: 'Sobremesa', quantity: 1, notes: null, options: [] },
      ],
    };
    const newOrders = [
      newOrder,
      ...Array.from({ length: 10 }, (_, index) =>
        queueOrder(
          `order-${index + 2}`,
          `2026-07-21T${String(index + 13).padStart(2, '0')}:00:00.000Z`,
        ),
      ),
    ];
    mocks.orderFindMany.mockImplementation(async (args: FindManyArgs) => {
      // O banco não garante a ordem dos detalhes: a das colunas é que vale.
      if (isDetailsQuery(args)) return newOrders.slice(0, 10).reverse();
      return mocks.orderFindMany.mock.calls.length === 1 ? newOrders : [];
    });

    const result = await getOrderBoardSnapshot(context, {
      localDate: '2026-07-21',
      onlyActive: false,
      delayedOnly: false,
    });

    expect(result.summary).toEqual({
      newCount: 11,
      preparingCount: 7,
      readyCount: 5,
      deliveryCount: 6,
      delayedCount: 3,
    });
    expect(Object.keys(result.lanes)).toEqual([
      'NEW',
      'PREPARATION',
      'READY_AND_DELIVERY',
      'FINISHED',
    ]);
    expect(result.lanes.NEW).toMatchObject({ total: 11, key: 'NEW' });
    expect(result.lanes.NEW.items.map(({ id }) => id)).toEqual(
      newOrders.slice(0, 10).map(({ id }) => id),
    );
    expect(result.lanes.NEW.nextCursor).not.toBeNull();
    expect(result.lanes.PREPARATION.total).toBe(7);
    expect(result.lanes.READY_AND_DELIVERY.total).toBe(11);
    expect(result.lanes.FINISHED.total).toBe(8);
    expect(result.lanes.NEW.items[0]).toMatchObject({
      itemCount: 4,
      customerNotes: ['X-Burguer: Sem cebola'],
      itemPreview: [
        {
          id: 'item-a',
          productName: 'X-Burguer',
          quantity: 2,
          notes: 'Sem cebola',
          options: ['Bacon'],
        },
        { id: 'item-b', productName: 'Batata', quantity: 1, notes: null, options: [] },
        { id: 'item-c', productName: 'Refrigerante', quantity: 1, notes: null, options: [] },
      ],
      promisedFulfillmentMinAt: '2026-07-21T13:30:00.000Z',
      promisedFulfillmentMaxAt: '2026-07-21T14:00:00.000Z',
    });
    expect(result.lanes.NEW.items[0]).not.toHaveProperty('customerPhone');
    expect(result.lanes.NEW.items[0]).not.toHaveProperty('deliveryAddress');
    expect(mocks.orderGroupBy).toHaveBeenCalledTimes(2);
    expect(mocks.orderFindMany).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        take: 11,
        where: expect.objectContaining({
          tenantId: 'tenant-a',
          storeId: 'store-a',
          status: { in: ['PENDING'] },
        }),
      }),
    );
    // Itens, mesa e entregador vêm uma vez só, para as listas todas e dentro da loja.
    const queries = mocks.orderFindMany.mock.calls.map(([args]) => args as FindManyArgs);
    const [details, ...others] = queries.filter(({ select }) => 'items' in select);
    expect(others).toEqual([]);
    expect(details?.where).toEqual({
      tenantId: 'tenant-a',
      storeId: 'store-a',
      id: { in: newOrders.slice(0, 10).map(({ id }) => id) },
    });
    expect(details?.select).not.toHaveProperty('_count');
    expect(details?.select.items).not.toHaveProperty('take');
    expect(mocks.orderFindMany).toHaveBeenNthCalledWith(
      4,
      expect.objectContaining({
        where: expect.objectContaining({
          tenantId: 'tenant-a',
          storeId: 'store-a',
          status: { in: ['DELIVERED', 'CANCELLED'] },
          AND: [
            {
              statusChangedAt: {
                gte: new Date('2026-07-21T08:00:00.000Z'),
                lt: new Date('2026-07-22T08:00:00.000Z'),
              },
            },
          ],
        }),
      }),
    );
  });

  it('só conta os agendados quando a lista enche', async () => {
    const scheduled = (length: number) =>
      Array.from({ length }, (_, index) =>
        queueOrder(`agendado-${index}`, '2026-07-21T12:00:00.000Z'),
      );
    const total = async (length: number) => {
      vi.clearAllMocks();
      mocks.orderGroupBy.mockResolvedValue([]);
      mocks.orderCount.mockResolvedValue(35);
      mocks.orderFindMany.mockImplementation(async (args: { take?: number }) =>
        args.take === 20 || !args.take ? scheduled(length) : [],
      );
      const { scheduled: result } = await getOrderBoardSnapshot(context, {
        localDate: '2026-07-21',
      });
      return [result?.items.length, result?.total, mocks.orderCount.mock.calls.length];
    };

    // Atrasados e antigos sempre são contados; agendados, só na segunda vez.
    expect(await total(3)).toEqual([3, 3, 2]);
    expect(await total(20)).toEqual([20, 35, 3]);
  });

  it('separa pedidos abertos há mais de 24 h das colunas', async () => {
    // "Agora" do quadro vem da marca d'água do banco (12:00): corte 24 h antes.
    const cutoff = new Date('2026-07-20T12:00:00.000Z');
    const isStaleQuery = (args: { where?: { AND?: unknown[] } }) =>
      args.where?.AND?.some(
        (condition) =>
          (condition as { OR?: { createdAt?: { lt?: Date } }[] }).OR?.[0]?.createdAt?.lt instanceof
          Date,
      ) ?? false;
    mocks.orderGroupBy.mockResolvedValue([]);
    mocks.orderCount.mockImplementation(async (args) => (isStaleQuery(args) ? 7 : 0));
    mocks.orderFindMany.mockImplementation(async (args) =>
      isStaleQuery(args) || isDetailsQuery(args)
        ? [queueOrder('order-old', '2026-07-18T12:00:00.000Z')]
        : [],
    );

    const result = await getOrderBoardSnapshot(context, {
      localDate: '2026-07-21',
      onlyActive: false,
      delayedOnly: false,
      query: 'Cliente',
    });

    expect(result.stale?.total).toBe(7);
    expect(result.stale?.items.map((order) => order.id)).toEqual(['order-old']);
    const staleCall = mocks.orderFindMany.mock.calls.find(([args]) => isStaleQuery(args));
    expect(staleCall?.[0]).toMatchObject({
      take: 50,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      where: {
        AND: expect.arrayContaining([
          {
            OR: [
              { scheduledFor: null, createdAt: { lt: cutoff } },
              { scheduledFor: { lt: cutoff } },
            ],
          },
        ]),
      },
    });
    // As colunas e os contadores só olham os pedidos das últimas 24 h.
    const summaryCall = mocks.orderGroupBy.mock.calls[0]?.[0];
    expect(summaryCall?.where.AND).toContainEqual({
      OR: [{ scheduledFor: null, createdAt: { gte: cutoff } }, { scheduledFor: { gte: cutoff } }],
    });
  });

  it('conta os antigos sem olhar os filtros e só traz a lista na busca', async () => {
    mocks.orderGroupBy.mockResolvedValue([]);
    mocks.orderCount.mockResolvedValue(3);
    mocks.orderFindMany.mockResolvedValue([]);

    const result = await getOrderBoardSnapshot(context, {
      localDate: '2026-07-21',
      statuses: ['PENDING'],
      modality: 'PICKUP',
      paymentStatus: 'PAID',
    });

    expect(result.stale).toEqual({ items: [], total: 3 });
    const staleCount = mocks.orderCount.mock.calls.at(-1)?.[0].where;
    expect(staleCount).toMatchObject({ tenantId: 'tenant-a', storeId: 'store-a' });
    expect(staleCount.status.in).toContain('OUT_FOR_DELIVERY');
    expect(staleCount.modality).toBeUndefined();
    expect(staleCount.paymentStatus).toBeUndefined();
  });

  it.each([
    ['OWNER', 13790],
    ['ATTENDANT', null],
  ] as const)(
    'o histórico mostra as vendas do dia da loja (%s)',
    async (tenantRole, salesTotal) => {
      mocks.orderGroupBy.mockImplementation(async (args) =>
        args.where.statusChangedAt
          ? [
              { status: 'DELIVERED', _count: { _all: 3 } },
              { status: 'CANCELLED', _count: { _all: 1 } },
            ]
          : [],
      );
      mocks.orderAggregate.mockResolvedValue({ _sum: { total: 13790 } });
      mocks.orderCount.mockResolvedValue(0);
      mocks.orderFindMany.mockResolvedValue([]);

      const result = await getOrderBoardSnapshot(
        { ...context, tenantRole },
        { localDate: '2026-07-21', statuses: ['CANCELLED'] },
      );

      // A lista segue o filtro; os números do dia, não.
      expect(result.lanes.FINISHED.total).toBe(1);
      expect(result.history).toEqual({ completed: 3, cancelled: 1, salesTotal });
      // O dia da loja vira às 5h de Fortaleza, e quem não vê vendas nem consulta a soma.
      const day = {
        gte: new Date('2026-07-21T08:00:00.000Z'),
        lt: new Date('2026-07-22T08:00:00.000Z'),
      };
      const finished = mocks.orderGroupBy.mock.calls.find(([args]) => args.where.statusChangedAt)!;
      expect(finished[0].where.statusChangedAt).toEqual(day);
      if (salesTotal === null) expect(mocks.orderAggregate).not.toHaveBeenCalled();
      else {
        expect(mocks.orderAggregate.mock.calls[0]![0].where.AND).toContainEqual({ createdAt: day });
      }
    },
  );

  it('a fila aberta não busca o horário da loja', async () => {
    mocks.orderGroupBy.mockResolvedValue([]);
    mocks.orderCount.mockResolvedValue(0);
    mocks.orderFindMany.mockResolvedValue([]);
    await getOrderBoardSnapshot(context, { localDate: '2026-07-21', statuses: ['PENDING'] });
    expect(mocks.storeFindFirst).not.toHaveBeenCalled();
  });

  it('separa os antigos já pagos e em entrega dos que precisam de alguém', async () => {
    mocks.orderFindMany
      .mockResolvedValueOnce([
        {
          ...queueOrder('order-1', '2026-07-18T12:00:00.000Z'),
          status: 'OUT_FOR_DELIVERY',
          paymentStatus: 'PAID',
          modality: 'DELIVERY',
        },
      ])
      .mockResolvedValueOnce([
        queueOrder('order-2', '2026-07-18T12:00:00.000Z'),
        queueOrder('order-3', '2026-07-19T12:00:00.000Z'),
      ]);
    mocks.orderCount.mockResolvedValue(9);

    const result = await getStaleOrders(context, 2);

    expect(result).toMatchObject({ readyTotal: 1, pendingTotal: 9 });
    expect(result.ready.map((order) => order.id)).toEqual(['order-1']);
    expect(result.pending).toHaveLength(2);
    const delivered = { status: 'OUT_FOR_DELIVERY', paymentStatus: 'PAID' };
    expect(mocks.orderFindMany.mock.calls[0]?.[0].where.AND).toEqual([
      expect.objectContaining({ tenantId: 'tenant-a', storeId: 'store-a' }),
      delivered,
    ]);
    expect(mocks.orderFindMany.mock.calls[1]?.[0].where.AND).toEqual([
      expect.objectContaining({ tenantId: 'tenant-a', storeId: 'store-a' }),
      { NOT: delivered },
    ]);
  });

  it('carrega board e baseline no mesmo snapshot autoritativo do banco', async () => {
    mocks.auditFindMany.mockResolvedValue([
      {
        id: 'audit-existing',
        createdAt: new Date('2026-07-21T12:00:01.000Z'),
      },
    ]);
    mocks.orderGroupBy.mockResolvedValueOnce([boardGroup('PENDING', 1)]).mockResolvedValueOnce([]);
    mocks.orderCount.mockResolvedValue(0);
    mocks.orderFindMany.mockResolvedValue([]);

    const result = await getOrderBoardBootstrap(context, {
      localDate: '2026-07-21',
      onlyActive: false,
      delayedOnly: false,
    });

    expect(result.initialBoard.summary.newCount).toBe(1);
    expect(result.notificationBaseline.processedEventIds).toEqual(['audit-existing']);
    expect(decodeOrderCursor(result.notificationBaseline.nextCursor)).toEqual({
      createdAt: new Date('2026-07-21T12:00:01.000Z'),
      id: 'audit-existing',
    });
    expect(mocks.transaction).toHaveBeenCalledTimes(1);
    expect(mocks.transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: 'RepeatableRead',
      maxWait: 5_000,
      timeout: 15_000,
    });
    expect(mocks.orderGroupBy).toHaveBeenCalledTimes(2);
    // Quadro vazio não busca detalhes.
    expect(mocks.orderFindMany.mock.calls.some(([args]) => isDetailsQuery(args))).toBe(false);
    expect(mocks.queryRaw).toHaveBeenCalledTimes(1);
    expect(mocks.auditFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        take: 250,
        where: expect.objectContaining({
          tenantId: 'tenant-a',
          storeId: 'store-a',
          createdAt: { gte: new Date('2026-07-21T11:55:00.000Z') },
        }),
      }),
    );
  });

  it.each(['FAILED', 'CANCELLED', 'REFUNDED'] as const)(
    'não oferece confirmação de pagamento impossível para PIX %s',
    async (paymentStatus) => {
      mocks.orderFindMany.mockResolvedValue([
        {
          ...queueOrder('order-1', '2026-07-21T12:00:00.000Z'),
          status: 'READY',
          paymentStatus,
        },
      ]);
      mocks.orderCount.mockResolvedValue(1);

      const result = await getOrderBoardLane(context, {
        localDate: '2026-07-21',
        onlyActive: false,
        delayedOnly: false,
        lane: 'READY_AND_DELIVERY',
        pageSize: 10,
      });

      expect(result.items[0]?.nextActionLabel).toBeNull();
    },
  );

  it('atualiza somente o resumo temporal sem recarregar as quatro colunas', async () => {
    mocks.orderCount.mockResolvedValue(4);

    const result = await getOrderBoardTemporalSummary(context, {
      localDate: '2026-07-21',
      onlyActive: false,
      delayedOnly: false,
      modality: 'DELIVERY',
    });

    expect(result).toEqual({
      delayedCount: 4,
      asOf: '2026-07-21T12:00:00.000Z',
      operationalSla: {
        enabled: false,
        enabledAt: null,
        warningMinutes: 2,
        criticalMinutes: 4,
      },
    });
    expect(mocks.orderCount).toHaveBeenCalledTimes(1);
    expect(mocks.orderFindMany).not.toHaveBeenCalled();
    expect(mocks.orderGroupBy).not.toHaveBeenCalled();
    expect(mocks.orderCount).toHaveBeenCalledWith({
      where: expect.objectContaining({
        tenantId: 'tenant-a',
        storeId: 'store-a',
        modality: 'DELIVERY',
      }),
    });
    expect(mocks.transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: 'RepeatableRead',
      maxWait: 5_000,
      timeout: 15_000,
    });
  });

  it('não conta concluídos nem cancelados como atrasados', async () => {
    mocks.orderGroupBy.mockResolvedValue([]);
    mocks.orderFindMany.mockResolvedValue([]);
    mocks.orderCount.mockResolvedValue(0);
    const filters = { localDate: '2026-07-21' };

    await getOrderBoardSnapshot(context, filters);
    await getOrderBoardTemporalSummary(context, filters);

    const late = mocks.orderCount.mock.calls
      .map(([args]) => args.where)
      .filter((where) => JSON.stringify(where).includes('promisedFulfillmentMaxAt'));
    expect(late).toHaveLength(2);
    for (const where of late) {
      expect(where.status).toEqual({
        in: ['PENDING', 'CONFIRMED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY'],
      });
    }
  });

  it('pagina cada coluna com cursor e total próprios', async () => {
    mocks.orderFindMany.mockResolvedValue([
      queueOrder('order-1', '2026-07-21T12:00:00.000Z'),
      queueOrder('order-2', '2026-07-21T13:00:00.000Z'),
      queueOrder('order-3', '2026-07-21T14:00:00.000Z'),
    ]);
    mocks.orderCount.mockResolvedValue(12);

    const result = await getOrderBoardLane(context, {
      localDate: '2026-07-21',
      onlyActive: false,
      delayedOnly: false,
      lane: 'PREPARATION',
      pageSize: 2,
    });

    expect(result.key).toBe('PREPARATION');
    expect(result.items).toHaveLength(2);
    expect(result.total).toBe(12);
    expect(result.nextCursor).not.toBeNull();
    expect(mocks.orderFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        take: 3,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        where: expect.objectContaining({
          tenantId: 'tenant-a',
          storeId: 'store-a',
          status: { in: ['CONFIRMED', 'PREPARING'] },
        }),
      }),
    );
    expect(mocks.orderCount).toHaveBeenCalledWith({
      where: expect.objectContaining({
        tenantId: 'tenant-a',
        storeId: 'store-a',
        status: { in: ['CONFIRMED', 'PREPARING'] },
      }),
    });
  });

  it('usa a data de finalização, não a criação, na coluna de finalizados', async () => {
    const finishedYesterdayCreatedTodayChanged = {
      ...queueOrder('order-9', '2026-07-20T12:00:00.000Z'),
      status: 'DELIVERED' as const,
      statusChangedAt: new Date('2026-07-21T12:00:00.000Z'),
      deliveredAt: new Date('2026-07-21T12:00:00.000Z'),
    };
    mocks.orderFindMany.mockResolvedValue([
      finishedYesterdayCreatedTodayChanged,
      {
        ...finishedYesterdayCreatedTodayChanged,
        id: 'order-8',
        statusChangedAt: new Date('2026-07-21T11:00:00.000Z'),
      },
    ]);
    mocks.orderCount.mockResolvedValue(2);

    const result = await getOrderBoardLane(context, {
      localDate: '2026-07-21',
      onlyActive: false,
      delayedOnly: false,
      lane: 'FINISHED',
      pageSize: 1,
    });

    expect(result.items[0]?.id).toBe('order-9');
    expect(decodeOrderCursor(result.nextCursor!)).toEqual({
      createdAt: new Date('2026-07-21T12:00:00.000Z'),
      id: 'order-9',
    });
    expect(mocks.orderFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        orderBy: [{ statusChangedAt: 'desc' }, { id: 'desc' }],
        where: expect.objectContaining({
          AND: [
            {
              statusChangedAt: {
                gte: new Date('2026-07-21T08:00:00.000Z'),
                lt: new Date('2026-07-22T08:00:00.000Z'),
              },
            },
          ],
        }),
      }),
    );
  });

  it('filtra o que falta receber em todas as formas de pagamento', async () => {
    mocks.orderGroupBy.mockResolvedValue([]);
    mocks.orderFindMany.mockResolvedValue([]);

    await getOrderBoardSnapshot(context, { localDate: '2026-07-21', paymentStatus: 'TO_COLLECT' });

    expect(JSON.stringify(mocks.orderFindMany.mock.calls[0]?.[0]?.where)).toContain(
      '"paymentStatus":{"in":["PENDING","CUSTOMER_REPORTED_PAID","FAILED"]}',
    );
    expect(JSON.stringify(mocks.orderFindMany.mock.calls)).not.toContain('TO_COLLECT');
  });

  it('filtra atrasos só pela previsão vencida e oculta finalizados', async () => {
    mocks.orderGroupBy.mockResolvedValueOnce([]).mockResolvedValueOnce([boardGroup('PENDING', 4)]);
    mocks.orderFindMany.mockResolvedValue([]);

    const result = await getOrderBoardSnapshot(context, {
      localDate: '2026-07-21',
      onlyActive: false,
      delayedOnly: true,
    });

    expect(result.lanes.FINISHED).toEqual({
      key: 'FINISHED',
      items: [],
      total: 0,
      nextCursor: null,
    });
    expect(result.summary.delayedCount).toBe(4);
    const delayedWhere = mocks.orderGroupBy.mock.calls[1]?.[0]?.where;
    expect(JSON.stringify(delayedWhere)).not.toContain('CUSTOMER_REPORTED_PAID');
    expect(JSON.stringify(delayedWhere)).not.toContain('paymentStatus');
    expect(delayedWhere.AND).toContainEqual({
      promisedFulfillmentMaxAt: { lt: new Date('2026-07-21T12:00:00.000Z') },
    });
    expect(mocks.orderCount).not.toHaveBeenCalled();
    expect(mocks.orderFindMany).toHaveBeenCalledTimes(3);
  });

  it('cria baseline sem notificar pedidos já existentes', async () => {
    mocks.auditFindMany.mockResolvedValue([
      {
        id: 'audit-existing',
        createdAt: new Date('2026-07-21T12:00:00.000Z'),
      },
    ]);

    const result = await getOrderNotificationSignals(context);

    expect(result.items).toEqual([]);
    expect(result.processedEventIds).toEqual(['audit-existing']);
    expect(decodeOrderCursor(result.nextCursor)).toEqual(
      expect.objectContaining({
        id: 'ffffffff-ffff-ffff-ffff-ffffffffffff',
      }),
    );
  });

  it('retorna novos sinais em ordem crescente e isolados por loja', async () => {
    mocks.auditFindMany.mockResolvedValueOnce([
      {
        id: 'audit-1',
        createdAt: new Date('2026-07-21T12:00:00.000Z'),
      },
    ]);
    const baseline = await getOrderNotificationSignals(context);
    mocks.auditFindMany.mockResolvedValueOnce([
      {
        id: 'audit-2',
        action: 'ORDER_CREATED',
        entity: 'Order',
        entityId: 'order-2',
        metadata: null,
        createdAt: new Date('2026-07-21T12:01:00.000Z'),
      },
    ]);
    mocks.orderFindMany.mockResolvedValue([{ id: 'order-2', orderNumber: 2 }]);

    const result = await getOrderNotificationSignals(context, baseline.nextCursor);

    expect(result.items).toEqual([
      {
        eventId: 'audit-2',
        orderId: 'order-2',
        orderNumber: 2,
        isNew: true,
        createdAt: '2026-07-21T12:01:00.000Z',
      },
    ]);
    expect(result.hasMore).toBe(false);
    expect(result.processedEventIds).toEqual(['audit-2']);
    expect(mocks.auditFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ tenantId: 'tenant-a', storeId: 'store-a' }),
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: 51,
      }),
    );
  });

  it('resolve mudanças de pagamento para o pedido sem expor metadata', async () => {
    mocks.auditFindMany.mockResolvedValue([
      {
        id: 'audit-payment',
        action: 'PAYMENT_CONFIRMED_MANUALLY',
        entity: 'Payment',
        entityId: 'payment-a',
        metadata: { orderId: 'order-a', previousStatus: 'PENDING', nextStatus: 'PAID' },
        createdAt: new Date('2026-07-21T12:02:00.000Z'),
      },
    ]);
    mocks.orderFindMany.mockResolvedValue([{ id: 'order-a', orderNumber: 12 }]);

    const result = await getOrderNotificationSignals(
      context,
      encodeOrderCursor({
        createdAt: new Date(0),
        id: '00000000-0000-0000-0000-000000000000',
      }),
    );

    expect(result.items).toEqual([
      {
        eventId: 'audit-payment',
        orderId: 'order-a',
        orderNumber: 12,
        isNew: false,
        createdAt: '2026-07-21T12:02:00.000Z',
      },
    ]);
    expect(result.items[0]).not.toHaveProperty('metadata');
  });

  it('recupera auditoria que ficou visível depois do avanço do cursor', async () => {
    const cursor = encodeOrderCursor({
      createdAt: new Date('2026-07-21T12:05:00.000Z'),
      id: 'audit-latest',
    });
    mocks.auditFindMany.mockResolvedValue([
      {
        id: 'audit-late',
        action: 'ORDER_CREATED',
        entity: 'Order',
        entityId: 'order-late',
        metadata: null,
        createdAt: new Date('2026-07-21T12:04:00.000Z'),
      },
    ]);
    mocks.orderFindMany.mockResolvedValue([{ id: 'order-late', orderNumber: 13 }]);

    const result = await getOrderNotificationSignals(context, cursor, ['audit-latest']);

    expect(result.items[0]).toEqual(
      expect.objectContaining({
        eventId: 'audit-late',
        orderId: 'order-late',
        isNew: true,
      }),
    );
    expect(result.nextCursor).toBe(cursor);
    expect(mocks.auditFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          OR: expect.arrayContaining([
            expect.objectContaining({
              createdAt: { gte: new Date('2026-07-21T12:00:00.000Z') },
            }),
          ]),
          id: { notIn: ['audit-latest'] },
        }),
      }),
    );
  });

  it('mantém overlap quando o baseline estava vazio e recupera commit tardio', async () => {
    const cursor = encodeOrderCursor({
      createdAt: new Date('2026-07-21T12:05:00.000Z'),
      id: 'ffffffff-ffff-ffff-ffff-ffffffffffff',
    });
    mocks.auditFindMany.mockResolvedValue([
      {
        id: 'audit-late-empty-baseline',
        action: 'ORDER_CREATED',
        entity: 'Order',
        entityId: 'order-late',
        metadata: null,
        createdAt: new Date('2026-07-21T12:04:30.000Z'),
      },
    ]);
    mocks.orderFindMany.mockResolvedValue([{ id: 'order-late', orderNumber: 14 }]);

    const result = await getOrderNotificationSignals(context, cursor, []);

    expect(result.items).toEqual([
      expect.objectContaining({
        eventId: 'audit-late-empty-baseline',
        orderId: 'order-late',
        orderNumber: 14,
      }),
    ]);
    expect(result.nextCursor).toBe(cursor);
    expect(mocks.auditFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          OR: expect.arrayContaining([
            { createdAt: { gte: new Date('2026-07-21T12:00:00.000Z') } },
          ]),
        }),
      }),
    );
  });

  it('aplica cursor composto e não repete a contagem de ativos', async () => {
    const first = queueOrder('order-2', '2026-07-21T13:00:00.000Z');
    mocks.orderFindMany.mockResolvedValue([
      first,
      queueOrder('order-1', '2026-07-21T12:00:00.000Z'),
    ]);
    const firstPage = await getOrderQueue(context, { pageSize: 1, status: 'PENDING' });
    expect(mocks.orderFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }),
    );

    vi.clearAllMocks();
    mocks.orderFindMany.mockResolvedValue([]);
    await getOrderQueue(context, {
      pageSize: 1,
      status: 'PENDING',
      cursor: firstPage.nextCursor ?? undefined,
    });

    expect(mocks.orderCount).not.toHaveBeenCalled();
    expect(mocks.orderFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ tenantId: 'tenant-a', storeId: 'store-a' }),
      }),
    );
  });

  it('carrega detalhes no escopo e limita dados financeiros do atendente', async () => {
    mocks.paymentHistoryFindMany.mockResolvedValue([
      {
        id: 'payment-history-a',
        fromStatus: 'PENDING',
        toStatus: 'CUSTOMER_REPORTED_PAID',
        actorNameSnapshot: 'Cliente',
        source: 'CUSTOMER',
        reasonCode: 'PAYMENT_NOT_IDENTIFIED',
        note: 'Observação financeira restrita',
        createdAt: new Date('2026-07-21T12:09:00.000Z'),
      },
    ]);
    mocks.orderFindFirst.mockResolvedValue({
      id: 'order-a',
      orderNumber: 7,
      customerName: 'Cliente',
      customerPhone: '(85) 99999-9999',
      modality: 'PICKUP',
      deliveryAddress: null,
      deliveryZoneName: null,
      deliveryStreet: null,
      deliveryNumber: null,
      deliveryNeighborhood: null,
      deliveryCity: null,
      deliveryState: null,
      deliveryPostalCode: null,
      promisedFulfillmentMinAt: null,
      promisedFulfillmentMaxAt: null,
      subtotal: 2500,
      discount: 0,
      deliveryFee: 0,
      total: 2500,
      paymentMethod: 'CASH',
      changeFor: 5000,
      paymentStatus: 'PENDING',
      status: 'READY',
      notes: 'Sem cebola',
      version: 3,
      createdAt: new Date('2026-07-21T12:00:00.000Z'),
      statusChangedAt: new Date('2026-07-21T12:10:00.000Z'),
      acceptedAt: new Date('2026-07-21T12:01:00.000Z'),
      preparingAt: new Date('2026-07-21T12:02:00.000Z'),
      readyAt: new Date('2026-07-21T12:10:00.000Z'),
      dispatchedAt: null,
      deliveredAt: null,
      cancellationReasonCode: null,
      cancellationNote: null,
      cancelledAt: null,
      items: [],
      store: { closingSettings: null },
      payment: {
        id: 'payment-a',
        method: 'CASH',
        status: 'PENDING',
        amount: 2500,
        paidAt: null,
        reportedAt: null,
        failedAt: null,
        failureReasonCode: null,
        cancelledAt: null,
        refundedAt: null,
        refundReasonCode: null,
        refundAmount: null,
      },
      statusHistory: [historyEntry()],
    });

    const result = await getOrderDetails(context, 'order-a');

    expect(mocks.orderFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'order-a', tenantId: 'tenant-a', storeId: 'store-a' },
      }),
    );
    expect(result.customer.phone).toBe('(85) 99999-9999');
    expect(result.payment.amount).toBeNull();
    expect(result.payment.changeFor).toBeNull();
    // Sem ver os detalhes do pagamento, a equipe ainda precisa saber o troco.
    expect(result.payment.change).toBe(2500);
    expect(result.allowedActions.complete).toBe(true);
    expect(result.allowedActions.cancel).toBe(false);
    expect(result.allowedActions.undo).toBe(true);
    expect(result.allowedActions.confirmPayment).toBe(true);
    expect(result.allowedActions.markPaymentFailed).toBe(false);
    expect(result.allowedActions.refundPayment).toBe(false);
    expect(result.allowedActions.askRefundMethod).toBe(false);
    expect(result.recentPaymentHistory).toEqual([
      expect.objectContaining({
        action: 'PENDING_CUSTOMER_REPORTED_PAID',
        actorName: 'Cliente',
        nextStatus: 'CUSTOMER_REPORTED_PAID',
        reasonCode: null,
        note: null,
      }),
    ]);
  });

  it('pagina histórico somente após confirmar o pedido no escopo', async () => {
    mocks.orderFindFirst.mockResolvedValue({ id: 'order-a' });
    mocks.historyFindMany.mockResolvedValue([
      historyEntry('history-2'),
      { ...historyEntry('history-1'), createdAt: new Date(Date.now() - 1000) },
    ]);

    const result = await getOrderHistory(context, 'order-a', { pageSize: 1 });

    expect(result.items).toHaveLength(1);
    expect(result.nextCursor).not.toBeNull();
    expect(mocks.orderFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'order-a', tenantId: 'tenant-a', storeId: 'store-a' },
      }),
    );
  });

  const DAY_SALES = {
    slot: 0,
    orderCount: BigInt(5),
    salesCents: BigInt(13000),
    completedCount: BigInt(3),
    pendingCount: BigInt(2),
    pendingCents: BigInt(4000),
    cancelledCount: BigInt(1),
    cancelledCents: BigInt(2500),
    refundedCount: BigInt(0),
    refundedCents: BigInt(0),
  };

  it('os números do dia vêm da conta única de vendas', async () => {
    mocks.queryRaw
      .mockResolvedValueOnce([DAY_SALES])
      .mockResolvedValueOnce([{ averageAcceptanceMinutes: 4.5, averagePreparationMinutes: 22 }]);

    const result = await getDailyOrderMetrics(
      { ...context, tenantRole: 'MANAGER', permissionOverrides: {} },
      '2026-07-21',
    );

    expect(result).toEqual({
      financialMetricsVisible: true,
      orderCount: 5,
      activeCount: 2,
      completedCount: 3,
      cancelledCount: 1,
      grossSales: 13000,
      paidRevenue: 9000,
      pendingRevenue: 4000,
      averageTicket: 2600,
      pendingPaymentCount: 2,
      averageAcceptanceMinutes: 4.5,
      averagePreparationMinutes: 22,
    });
  });

  it('não retorna valores em dinheiro sem VIEW_BASIC_REPORTS', async () => {
    mocks.queryRaw
      .mockResolvedValueOnce([DAY_SALES])
      .mockResolvedValueOnce([{ averageAcceptanceMinutes: null, averagePreparationMinutes: null }]);

    const result = await getDailyOrderMetrics(context, '2026-07-21');

    expect(result).toMatchObject({
      financialMetricsVisible: false,
      orderCount: 5,
      grossSales: null,
      paidRevenue: null,
      pendingRevenue: null,
      averageTicket: null,
      pendingPaymentCount: null,
    });
  });

  it('agrega contagens ativas sem limite de página', async () => {
    mocks.orderGroupBy.mockResolvedValue([
      { status: 'PENDING', _count: { _all: 120 } },
      { status: 'PREPARING', _count: { _all: 30 } },
      { status: 'READY', _count: { _all: 10 } },
      { status: 'OUT_FOR_DELIVERY', _count: { _all: 5 } },
    ]);
    mocks.orderCount.mockResolvedValueOnce(4).mockResolvedValueOnce(2).mockResolvedValueOnce(3);

    await expect(getActiveOrderCounts(context)).resolves.toEqual({
      total: 165,
      pending: 120,
      preparing: 30,
      ready: 15,
      late: 3,
      stale: 4,
      scheduled: 2,
    });
    expect(mocks.orderGroupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ AND: expect.any(Array) }),
      }),
    );
  });
});
