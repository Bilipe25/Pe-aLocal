import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  canAuthorizeCustomerOrderTracking,
  getCustomerOrderDetails,
  getCustomerOrderTrackingState,
  getCustomerOrderTrackingStates,
  getPublicPaymentStatusLabel,
  toCustomerOrderSummaries,
  toCustomerOrderTrackingState,
} from '@/server/services/customer-order-tracking.service';

const mocks = vi.hoisted(() => ({
  getOrderTrackingStateByPublicToken: vi.fn(),
  getFullPublicOrderDetailsByToken: vi.fn(),
  hasActiveOrderTrackingToken: vi.fn(),
  orderFindMany: vi.fn(),
  productFindMany: vi.fn(),
}));

vi.mock('@/server/database/client', () => ({
  getDb: () => ({
    order: { findMany: mocks.orderFindMany },
    product: { findMany: mocks.productFindMany },
  }),
}));

vi.mock('@/server/repositories/order.repository', () => ({
  getOrderTrackingStateByPublicToken: mocks.getOrderTrackingStateByPublicToken,
  getFullPublicOrderDetailsByToken: mocks.getFullPublicOrderDetailsByToken,
  hasActiveOrderTrackingToken: mocks.hasActiveOrderTrackingToken,
}));

const base = {
  orderNumber: 42,
  modality: 'PICKUP' as const,
  status: 'PREPARING' as const,
  paymentStatus: 'PENDING' as const,
  version: 3,
  createdAt: new Date('2026-07-22T12:00:00.000Z'),
  statusChangedAt: new Date('2026-07-22T12:05:00.000Z'),
  preparingAt: new Date('2026-07-22T12:05:00.000Z'),
  readyAt: null,
  dispatchedAt: null,
  promisedFulfillmentMinAt: new Date('2026-07-22T12:35:00.000Z'),
  promisedFulfillmentMaxAt: new Date('2026-07-22T12:55:00.000Z'),
  updatedAt: new Date('2026-07-22T12:06:00.000Z'),
  cancellationReasonCode: null,
  estimatedTimeMinMinutes: 30,
  estimatedTimeMaxMinutes: 50,
};

const NOW = new Date('2026-07-22T12:10:00.000Z');

describe('acompanhamento público do pedido', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
  });
  afterEach(() => vi.useRealTimers());

  it('gera uma previsão usando a etapa atual e sem dados pessoais', () => {
    const state = toCustomerOrderTrackingState(base);

    expect(state.estimate).toEqual({
      label: 'Previsão para retirada',
      minAt: '2026-07-22T12:35:00.000Z',
      maxAt: '2026-07-22T12:55:00.000Z',
    });
    expect(state).not.toHaveProperty('orderId');
    expect(state).not.toHaveProperty('customerPhone');
    expect(state).not.toHaveProperty('deliveryAddress');
  });

  it('comunica cancelamento sem expor a observação interna', () => {
    const state = toCustomerOrderTrackingState({
      ...base,
      status: 'CANCELLED',
      cancellationReasonCode: 'PRODUCT_UNAVAILABLE',
    });

    expect(state.estimate).toBeNull();
    expect(state.cancellationMessage).toBe(
      'A loja cancelou o pedido porque um item ficou indisponível.',
    );
    expect(JSON.stringify(state)).not.toContain('cancellationNote');
  });

  it('refaz a previsão a partir da etapa atual quando a prometida já venceu', () => {
    // Pedido aceito com atraso: a janela do checkout (12:35–12:55) já passou.
    const state = toCustomerOrderTrackingState(
      {
        ...base,
        modality: 'DELIVERY',
        status: 'CONFIRMED',
        statusChangedAt: new Date('2026-07-22T19:00:00.000Z'),
        preparingAt: null,
      },
      new Date('2026-07-22T19:01:00.000Z'),
    );

    expect(state.estimate).toEqual({
      label: 'Previsão de chegada',
      minAt: '2026-07-22T19:30:00.000Z',
      maxAt: '2026-07-22T19:50:00.000Z',
    });
  });

  it('marca a previsão vencida como atraso em vez de sumir com o horário', () => {
    const late = new Date('2026-07-22T20:00:00.000Z');
    expect(toCustomerOrderTrackingState(base, late).estimate).toMatchObject({
      maxAt: '2026-07-22T12:55:00.000Z',
      late: true,
    });
    expect(
      toCustomerOrderTrackingState({ ...base, status: 'PENDING', preparingAt: null }, late)
        .estimate,
    ).toMatchObject({ maxAt: '2026-07-22T12:55:00.000Z', late: true });
    expect(
      toCustomerOrderTrackingState({ ...base, status: 'DELIVERED' }, late).estimate,
    ).toBeNull();
  });

  it('mantém a janela agendada escolhida pelo cliente mesmo depois dela', () => {
    const state = toCustomerOrderTrackingState(
      { ...base, scheduledFor: new Date('2026-07-22T12:35:00.000Z') },
      new Date('2026-07-22T20:00:00.000Z'),
    );
    expect(state.estimate).toMatchObject({ label: 'Retirada agendada', scheduled: true });
  });

  it('diferencia falha de criação do Pix de pagamento não identificado', () => {
    expect(
      getPublicPaymentStatusLabel({
        paymentStatus: 'FAILED',
        provider: 'MERCADO_PAGO',
        cancellationReasonCode: 'ONLINE_PAYMENT_CREATION_FAILED',
      }),
    ).toBe('Falha ao gerar o Pix');
    expect(
      getPublicPaymentStatusLabel({
        paymentStatus: 'FAILED',
        provider: null,
        cancellationReasonCode: 'PAYMENT_NOT_IDENTIFIED',
      }),
    ).toBe('Pagamento não identificado');
  });

  it('mantém a promessa criada no checkout mesmo se a configuração da loja mudar', () => {
    const state = toCustomerOrderTrackingState({
      ...base,
      promisedFulfillmentMinAt: new Date('2026-07-22T12:20:00.000Z'),
      promisedFulfillmentMaxAt: new Date('2026-07-22T12:40:00.000Z'),
      estimatedTimeMinMinutes: 90,
      estimatedTimeMaxMinutes: 120,
    });

    expect(state.estimate).toEqual({
      label: 'Previsão para retirada',
      minAt: '2026-07-22T12:20:00.000Z',
      maxAt: '2026-07-22T12:40:00.000Z',
    });
  });

  it('consulta pelo token e slug canônico e aplica defaults seguros', async () => {
    mocks.getOrderTrackingStateByPublicToken.mockResolvedValue({
      ...base,
      promisedFulfillmentMinAt: null,
      promisedFulfillmentMaxAt: null,
      store: { settings: null },
    });

    const result = await getCustomerOrderTrackingState('token-a', 'burger-do-ze');

    expect(mocks.getOrderTrackingStateByPublicToken).toHaveBeenCalledWith(
      'token-a',
      'burger-do-ze',
    );
    expect(result?.estimate).toEqual(
      expect.objectContaining({
        minAt: '2026-07-22T12:35:00.000Z',
        maxAt: '2026-07-22T12:55:00.000Z',
      }),
    );
  });

  it('autoriza o canal com a consulta mínima de existência', async () => {
    mocks.hasActiveOrderTrackingToken.mockResolvedValue(true);

    await expect(canAuthorizeCustomerOrderTracking('token-a', 'burger-do-ze')).resolves.toBe(true);
    expect(mocks.hasActiveOrderTrackingToken).toHaveBeenCalledWith('token-a', 'burger-do-ze');
    expect(mocks.getOrderTrackingStateByPublicToken).not.toHaveBeenCalled();
  });

  it('carrega o histórico em lote e preserva a ordem dos tokens', async () => {
    mocks.orderFindMany.mockResolvedValue([
      {
        ...base,
        publicToken: 'token-b',
        total: 4_290,
        items: [
          {
            productId: 'product-a',
            productName: 'X-Burguer',
            unitPrice: 4_290,
            quantity: 1,
          },
        ],
        store: { settings: null },
      },
    ]);

    // Pedido antigo, sem foto guardada: usa a foto do produto.
    mocks.productFindMany.mockResolvedValue([
      { id: 'product-a', imageUrl: null, imageAssetId: 'asset-a' },
    ]);

    const result = await getCustomerOrderTrackingStates(['token-a', 'token-b'], 'burger-do-ze');

    expect(mocks.orderFindMany).toHaveBeenCalledTimes(1);
    expect(mocks.orderFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          publicToken: { in: ['token-a', 'token-b'] },
          store: { slug: 'burger-do-ze' },
        }),
      }),
    );
    expect(result[0]).toBeNull();
    expect(result[1]).toEqual(
      expect.objectContaining({
        orderNumber: 42,
        totalCents: 4_290,
        itemsSummary: '1x X-Burguer',
        image: { assetId: 'asset-a', url: null },
      }),
    );
  });

  describe('situação dos pedidos na aba Pedidos', () => {
    const now = new Date('2026-08-01T15:00:00.000Z');
    const minutesAgo = (minutes: number) => new Date(now.getTime() - minutes * 60_000);
    const summarize = async (overrides: object) => {
      const [summary] = await toCustomerOrderSummaries(
        [
          {
            ...base,
            tenantId: 'tenant-a',
            storeId: 'store-a',
            publicToken: 'token-a',
            total: 4_290,
            items: [],
            modality: 'DELIVERY',
            status: 'PENDING',
            createdAt: minutesAgo(120),
            statusChangedAt: minutesAgo(120),
            preparingAt: null,
            readyAt: null,
            dispatchedAt: null,
            scheduledFor: null,
            promisedFulfillmentMinAt: minutesAgo(70),
            promisedFulfillmentMaxAt: minutesAgo(60),
            mercadoPagoPayment: null,
            store: { settings: null },
            ...overrides,
          } as never,
        ],
        now,
      );
      return summary!;
    };

    it('marca atraso depois do fim da previsão e "sem atualização" depois de 2 horas', async () => {
      expect((await summarize({ promisedFulfillmentMaxAt: minutesAgo(-5) })).delay).toBeNull();
      expect((await summarize({})).delay).toBe('LATE');
      const stopped = {
        createdAt: minutesAgo(300),
        statusChangedAt: minutesAgo(300),
        promisedFulfillmentMinAt: minutesAgo(131),
        promisedFulfillmentMaxAt: minutesAgo(121),
      };
      expect((await summarize(stopped)).delay).toBe('STALE');
      expect((await summarize({ ...stopped, status: 'DELIVERED' })).delay).toBeNull();
    });

    it('não chama de atrasado o pedido pronto no balcão nem o que espera o Pix', async () => {
      const ready = { status: 'READY', readyAt: minutesAgo(65), statusChangedAt: minutesAgo(65) };
      expect((await summarize({ ...ready, modality: 'PICKUP' })).delay).toBeNull();
      expect((await summarize({ ...ready, modality: 'DELIVERY' })).delay).toBe('LATE');

      const waiting = await summarize({
        status: 'AWAITING_PAYMENT',
        createdAt: minutesAgo(400),
        promisedFulfillmentMaxAt: minutesAgo(300),
        mercadoPagoPayment: {
          creationStatus: 'CREATED',
          qrCode: 'pix-de-teste',
          expiresAt: new Date(now.getTime() + 90_000),
        },
      });
      expect(waiting).toMatchObject({
        delay: null,
        forecast: null,
        pix: { qrCode: 'pix-de-teste', remainingSeconds: 90 },
      });
    });

    it('não entrega o código Pix depois que o pedido saiu do pagamento', async () => {
      const paid = await summarize({
        mercadoPagoPayment: { creationStatus: 'CREATED', qrCode: 'pix', expiresAt: now },
      });
      expect(paid.pix).toBeNull();
    });
  });

  it('usa o snapshot da imagem do pedido sem depender do produto atual', async () => {
    mocks.getFullPublicOrderDetailsByToken.mockResolvedValue({
      id: 'order-a',
      tenantId: 'tenant-a',
      storeId: 'store-a',
      orderNumber: 42,
      status: 'DELIVERED',
      modality: 'PICKUP',
      paymentMethod: 'PIX',
      paymentStatus: 'PAID',
      subtotal: 4_290,
      deliveryFee: 0,
      discount: 0,
      total: 4_290,
      deliveryStreet: null,
      deliveryNumber: null,
      deliveryNeighborhood: null,
      deliveryCity: null,
      deliveryComplement: null,
      createdAt: new Date('2026-08-01T12:00:00.000Z'),
      statusChangedAt: new Date('2026-08-01T13:00:00.000Z'),
      acceptedAt: new Date('2026-08-01T12:05:00.000Z'),
      preparingAt: new Date('2026-08-01T12:10:00.000Z'),
      readyAt: new Date('2026-08-01T12:45:00.000Z'),
      dispatchedAt: null,
      deliveredAt: new Date('2026-08-01T13:00:00.000Z'),
      cancelledAt: null,
      items: [
        {
          id: 'item-a',
          productId: 'product-a',
          productName: 'X-Burguer',
          unitPrice: 4_290,
          quantity: 1,
          notes: null,
          itemTotal: 4_290,
          imageUrl: '/api/store-assets/asset-snapshot?width=768',
          imageAssetId: 'asset-snapshot',
          options: [],
        },
      ],
    });

    const result = await getCustomerOrderDetails('token-a', 'burger-do-ze');

    expect(mocks.productFindMany).not.toHaveBeenCalled();
    expect(result?.items[0]).toMatchObject({
      imageUrl: '/api/store-assets/asset-snapshot?width=192',
      imageAssetId: 'asset-snapshot',
    });
  });
});
