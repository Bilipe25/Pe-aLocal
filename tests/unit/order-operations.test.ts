import { describe, expect, it } from 'vitest';

import {
  getOrderOperationalSnapshot,
  getOrderStageAlertThresholdMinutes,
  type OrderOperationalInput,
} from '@/domain/orders/order-operations';

const createdAt = new Date('2026-07-22T12:00:00.000Z');

function input(overrides: Partial<OrderOperationalInput> = {}): OrderOperationalInput {
  return {
    status: 'PENDING' as const,
    modality: 'PICKUP' as const,
    paymentMethod: 'CASH' as const,
    paymentStatus: 'PENDING' as const,
    createdAt,
    acceptedAt: null,
    preparingAt: null,
    readyAt: null,
    dispatchedAt: null,
    deliveredAt: null,
    cancelledAt: null,
    statusChangedAt: createdAt,
    estimatedTimeMaxMinutes: 40,
    ...overrides,
  };
}

describe('tempo e alertas operacionais do pedido', () => {
  it('alerta pedido elegível sem aceite após dois minutos', () => {
    const snapshot = getOrderOperationalSnapshot(
      input({
        operationalSla: {
          enabled: true,
          enabledAt: new Date('2026-07-22T11:59:00.000Z'),
        },
      }),
      new Date('2026-07-22T12:03:00.000Z'),
    );

    expect(snapshot.stageLabel).toBe('Aguardando aceite');
    expect(snapshot.elapsedMinutes).toBe(3);
    expect(snapshot.alerts).toContainEqual(
      expect.objectContaining({ code: 'ACCEPTANCE_OVERDUE', severity: 'warning' }),
    );
  });

  it('não aplica alerta de aceite antes da ativação nem enquanto aguarda pagamento', () => {
    const config = {
      enabled: true,
      enabledAt: new Date('2026-07-22T12:01:00.000Z'),
    };
    const beforeActivation = getOrderOperationalSnapshot(
      input({ operationalSla: config }),
      new Date('2026-07-22T12:10:00.000Z'),
    );
    const awaitingPayment = getOrderOperationalSnapshot(
      input({ status: 'AWAITING_PAYMENT', operationalSla: config }),
      new Date('2026-07-22T12:10:00.000Z'),
    );

    expect(beforeActivation.alerts).toEqual([]);
    expect(awaitingPayment.stageLabel).toBe('Aguardando pagamento');
    expect(awaitingPayment.alerts).toEqual([]);
  });

  it('usa a estimativa máxima da loja para alertar preparo atrasado', () => {
    const snapshot = getOrderOperationalSnapshot(
      input({
        status: 'PREPARING',
        acceptedAt: new Date('2026-07-22T12:02:00.000Z'),
        preparingAt: new Date('2026-07-22T12:05:00.000Z'),
        statusChangedAt: new Date('2026-07-22T12:05:00.000Z'),
      }),
      new Date('2026-07-22T12:46:00.000Z'),
    );

    expect(snapshot.durations.preparationMinutes).toBe(41);
    expect(snapshot.alerts).toContainEqual(
      expect.objectContaining({
        code: 'PREPARATION_OVERDUE',
        label: 'Preparo em atraso há 1 min',
      }),
    );
  });

  it('diferencia espera de retirada e de despacho', () => {
    const readyAt = new Date('2026-07-22T12:10:00.000Z');
    const pickup = getOrderOperationalSnapshot(
      input({ status: 'READY', readyAt, statusChangedAt: readyAt }),
      new Date('2026-07-22T12:26:00.000Z'),
    );
    const delivery = getOrderOperationalSnapshot(
      input({ status: 'READY', modality: 'DELIVERY', readyAt, statusChangedAt: readyAt }),
      new Date('2026-07-22T12:16:00.000Z'),
    );

    expect(pickup.alerts[0]?.code).toBe('READY_WAITING_PICKUP');
    expect(delivery.alerts[0]?.code).toBe('READY_WAITING_DISPATCH');
  });

  it('sinaliza pagamento informado sem misturar pagamento com status operacional', () => {
    const snapshot = getOrderOperationalSnapshot(
      input({ paymentMethod: 'PIX', paymentStatus: 'CUSTOMER_REPORTED_PAID' }),
      new Date('2026-07-22T12:01:00.000Z'),
    );

    expect(snapshot.stageLabel).toBe('Aguardando aceite');
    expect(snapshot.alerts[0]?.code).toBe('PAYMENT_REVIEW_REQUIRED');
  });

  it('calcula durações encerradas sem continuar aumentando depois da entrega', () => {
    const snapshot = getOrderOperationalSnapshot(
      input({
        status: 'DELIVERED',
        modality: 'DELIVERY',
        acceptedAt: new Date('2026-07-22T12:02:00.000Z'),
        preparingAt: new Date('2026-07-22T12:05:00.000Z'),
        readyAt: new Date('2026-07-22T12:25:00.000Z'),
        dispatchedAt: new Date('2026-07-22T12:30:00.000Z'),
        deliveredAt: new Date('2026-07-22T12:50:00.000Z'),
        statusChangedAt: new Date('2026-07-22T12:50:00.000Z'),
      }),
      new Date('2026-07-22T15:00:00.000Z'),
    );

    expect(snapshot.durations).toEqual({
      acceptanceMinutes: 2,
      preparationMinutes: 20,
      readyMinutes: 5,
      deliveryMinutes: 20,
      totalMinutes: 50,
    });
    expect(snapshot.alerts).toEqual([]);
  });
});

describe('pedidos agendados no relógio operacional', () => {
  const sla = { enabled: true, enabledAt: new Date('2026-07-22T11:00:00.000Z') };
  // Agendado para 18:00Z; a janela de liberação começa às 17:00Z.
  const scheduledFor = new Date('2026-07-22T18:00:00.000Z');

  it('não alerta aceite nem preparo antes da janela de liberação', () => {
    const pending = getOrderOperationalSnapshot(
      input({ scheduledFor, operationalSla: sla }),
      new Date('2026-07-22T16:00:00.000Z'),
    );
    const confirmed = getOrderOperationalSnapshot(
      input({
        status: 'CONFIRMED',
        acceptedAt: new Date('2026-07-22T12:05:00.000Z'),
        statusChangedAt: new Date('2026-07-22T12:05:00.000Z'),
        scheduledFor,
      }),
      new Date('2026-07-22T16:00:00.000Z'),
    );

    expect(pending.alerts).toEqual([]);
    expect(pending.elapsedMinutes).toBe(0);
    expect(confirmed.alerts).toEqual([]);
    expect(confirmed.stageStartedAt.toISOString()).toBe('2026-07-22T17:00:00.000Z');
  });

  it('volta a contar a partir da janela de liberação', () => {
    const confirmed = getOrderOperationalSnapshot(
      input({
        status: 'CONFIRMED',
        acceptedAt: new Date('2026-07-22T12:05:00.000Z'),
        statusChangedAt: new Date('2026-07-22T12:05:00.000Z'),
        scheduledFor,
      }),
      new Date('2026-07-22T17:06:00.000Z'),
    );

    expect(confirmed.elapsedMinutes).toBe(6);
    expect(confirmed.alerts).toContainEqual(
      expect.objectContaining({ code: 'PREPARATION_OVERDUE', severity: 'warning' }),
    );
  });

  it('usa o mesmo limite de 15 min para mesa pronta no cartão e no painel', () => {
    const limit = (modality: 'DINE_IN' | 'PICKUP' | 'DELIVERY') =>
      getOrderStageAlertThresholdMinutes(
        {
          status: 'READY',
          modality,
          estimatedTimeMaxMinutes: 50,
        },
        createdAt,
      );
    expect([limit('DINE_IN'), limit('PICKUP'), limit('DELIVERY')]).toEqual([15, 15, 5]);
  });

  it('o atraso segue a hora prometida, mesmo que o prazo da loja mude depois', () => {
    const at = (minutes: number) => new Date(createdAt.getTime() + minutes * 60_000);
    const order = input({
      status: 'PREPARING',
      acceptedAt: at(5),
      preparingAt: at(10),
      statusChangedAt: at(10),
      // Prometido com +20 min; a loja já voltou para 40.
      promisedFulfillmentMaxAt: at(60),
      estimatedTimeMaxMinutes: 40,
    });
    const codes = (now: Date) =>
      getOrderOperationalSnapshot(order, now).alerts.map((alert) => alert.code);
    expect(codes(at(55))).not.toContain('PREPARATION_OVERDUE');
    expect(codes(at(61))).toContain('PREPARATION_OVERDUE');
    expect(getOrderStageAlertThresholdMinutes(order, at(10))).toBe(50);
    // Pedido antigo, sem promessa gravada: vale o prazo da loja.
    expect(
      getOrderStageAlertThresholdMinutes({ ...order, promisedFulfillmentMaxAt: null }, at(10)),
    ).toBe(40);
  });
});
