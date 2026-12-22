import { describe, expect, it } from 'vitest';

import {
  buildDiningSessionFinancialSummary,
  buildDiningTableProgress,
  canAutoRolloverDiningSession,
  evaluateDiningSessionClose,
  getDiningSessionLastActivity,
  isDiningSessionStale,
  splitDiningBill,
} from '@/domain/dining-room';

const order = (
  id: string,
  status: 'PENDING' | 'AWAITING_PAYMENT' | 'DELIVERED' | 'CANCELLED',
  paymentStatus: 'PENDING' | 'PAID' | 'FAILED' | 'CANCELLED' | 'REFUNDED',
  total: number,
) => ({ id, status, paymentStatus, total });

describe('andamento e divisão da conta', () => {
  const at = (minute: number) => new Date(Date.UTC(2026, 7, 20, 18, minute));
  const active = (status: 'PENDING' | 'PREPARING' | 'READY', minute: number, origin?: 'POS') => ({
    ...order(`${status}-${minute}`, 'PENDING', 'PENDING', 1_000),
    status,
    origin: origin ?? ('DINE_IN_QR' as const),
    statusChangedAt: at(minute),
  });

  it('mostra o que falta fazer e conta a espera desde o aviso mais antigo', () => {
    expect(
      buildDiningTableProgress({
        orders: [active('PENDING', 20), active('PREPARING', 5), active('READY', 12)],
        openRequests: [{ createdAt: at(15) }],
      }),
    ).toEqual({
      newOrderCount: 1,
      preparingOrderCount: 1,
      readyOrderCount: 1,
      waitingSince: at(12),
      needsPresenceCheck: false,
    });
  });

  it('pede para conferir a mesa só no primeiro pedido feito pelo QR', () => {
    const check = (orders: ReturnType<typeof active>[]) =>
      buildDiningTableProgress({ orders, openRequests: [] }).needsPresenceCheck;
    expect(check([active('PENDING', 1)])).toBe(true);
    expect(check([active('PENDING', 1, 'POS')])).toBe(false);
    expect(check([active('PREPARING', 1), active('PENDING', 2)])).toBe(false);
    expect(check([])).toBe(false);
  });

  it('divide a conta sem perder centavos', () => {
    expect(splitDiningBill(10_000, 3)).toEqual([
      { people: 2, amountCents: 3_333 },
      { people: 1, amountCents: 3_334 },
    ]);
    expect(splitDiningBill(9_000, 3)).toEqual([{ people: 3, amountCents: 3_000 }]);
  });
});

describe('domínio da sessão de mesa', () => {
  it('deriva total, pago, pendente, cancelado e reembolsado sem duplicar saldo', () => {
    const summary = buildDiningSessionFinancialSummary([
      order('1', 'DELIVERED', 'PAID', 4_200),
      order('2', 'PENDING', 'PENDING', 3_190),
      order('3', 'AWAITING_PAYMENT', 'PENDING', 1_800),
      order('4', 'CANCELLED', 'CANCELLED', 2_000),
      order('5', 'DELIVERED', 'REFUNDED', 1_500),
    ]);

    expect(summary).toEqual({
      orderCount: 5,
      consideredOrderCount: 4,
      cancelledOrderCount: 1,
      totalConsideredCents: 9_190,
      paidCents: 4_200,
      pendingCents: 4_990,
      refundedCents: 1_500,
      paymentsRequiringAction: 2,
    });
  });

  it('bloqueia fechamento por pedido, depois pagamento e depois request', () => {
    expect(
      evaluateDiningSessionClose({
        orders: [order('1', 'PENDING', 'PENDING', 1_000)],
        openRequestCount: 0,
      }),
    ).toMatchObject({ canClose: false, activeOrderCount: 1 });
    expect(
      evaluateDiningSessionClose({
        orders: [order('1', 'DELIVERED', 'PENDING', 1_000)],
        openRequestCount: 0,
      }),
    ).toMatchObject({ canClose: false, paymentsRequiringAction: 1 });
    expect(
      evaluateDiningSessionClose({
        orders: [order('1', 'DELIVERED', 'PAID', 1_000)],
        openRequestCount: 1,
      }),
    ).toMatchObject({ canClose: false, openRequestCount: 1 });
  });

  it('sinaliza pagamento de pedido cancelado que ainda precisa de resolução sem criar saldo devido', () => {
    const summary = buildDiningSessionFinancialSummary([order('1', 'CANCELLED', 'PAID', 2_500)]);
    expect(summary).toMatchObject({
      totalConsideredCents: 0,
      paidCents: 0,
      pendingCents: 0,
      paymentsRequiringAction: 1,
    });
  });

  it('Pix vencido ou recusado não prende a mesa', () => {
    const orders = [
      order('1', 'DELIVERED', 'PAID', 1_000),
      order('2', 'CANCELLED', 'FAILED', 2_500),
    ];
    expect(buildDiningSessionFinancialSummary(orders)).toMatchObject({
      totalConsideredCents: 1_000,
      pendingCents: 0,
      paymentsRequiringAction: 0,
    });
    expect(evaluateDiningSessionClose({ orders, openRequestCount: 0 }).canClose).toBe(true);
    expect(canAutoRolloverDiningSession({ orders, openRequestCount: 0 })).toBe(true);
  });

  it('pagamento que falhou em pedido não cancelado continua pendente', () => {
    const orders = [order('1', 'DELIVERED', 'FAILED', 1_000)];
    expect(evaluateDiningSessionClose({ orders, openRequestCount: 0 }).canClose).toBe(false);
  });

  it('considera esquecido só após 6 h sem pedido nem chamado aberto', () => {
    const openedAt = new Date('2026-12-15T10:00:00.000Z');
    const orders = [{ createdAt: new Date('2026-12-15T12:00:00.000Z') }];
    const last = getDiningSessionLastActivity({ openedAt, orders, openRequests: [] });
    expect(isDiningSessionStale(last, new Date('2026-12-15T17:59:59.000Z'))).toBe(false);
    expect(isDiningSessionStale(last, new Date('2026-12-15T18:00:00.000Z'))).toBe(true);
    const withCall = getDiningSessionLastActivity({
      openedAt,
      orders,
      openRequests: [{ createdAt: new Date('2026-12-15T17:00:00.000Z') }],
    });
    expect(isDiningSessionStale(withCall, new Date('2026-12-15T18:00:00.000Z'))).toBe(false);
  });

  it('só permite rollover quando existe histórico e tudo está resolvido', () => {
    expect(canAutoRolloverDiningSession({ orders: [], openRequestCount: 0 })).toBe(false);
    expect(
      canAutoRolloverDiningSession({
        orders: [order('1', 'DELIVERED', 'PAID', 1_000), order('2', 'CANCELLED', 'CANCELLED', 500)],
        openRequestCount: 0,
      }),
    ).toBe(true);
  });

  it('mantém o mesmo atendimento enquanto a mesa teve pedido recente', () => {
    const now = new Date('2026-12-15T20:00:00.000Z');
    const settled = [order('1', 'DELIVERED', 'PAID', 1_000)];
    expect(
      canAutoRolloverDiningSession({
        orders: settled,
        openRequestCount: 0,
        lastActivityAt: new Date('2026-12-15T19:50:00.000Z'),
        now,
      }),
    ).toBe(false);
    expect(
      canAutoRolloverDiningSession({
        orders: settled,
        openRequestCount: 0,
        lastActivityAt: new Date('2026-12-15T19:30:00.000Z'),
        now,
      }),
    ).toBe(true);
  });
});
