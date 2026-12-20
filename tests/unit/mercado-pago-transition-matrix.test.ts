import { describe, expect, it } from 'vitest';

import { decideMercadoPagoTransition } from '@/lib/mercado-pago/transition-matrix';

describe('Mercado Pago transition matrix', () => {
  it('never downgrades a paid payment', () => {
    expect(
      decideMercadoPagoTransition({
        currentPaymentStatus: 'PAID',
        currentOrderStatus: 'PREPARING',
        mapped: 'FAILED',
      }),
    ).toEqual({ kind: 'ALERT', code: 'NON_MONOTONIC_AFTER_PAID', priority: 'CRITICAL' });
  });

  it('accepts only a full refund after paid', () => {
    expect(
      decideMercadoPagoTransition({
        currentPaymentStatus: 'PAID',
        currentOrderStatus: 'DELIVERED',
        mapped: 'REFUNDED',
      }),
    ).toEqual({ kind: 'TRANSITION', paymentStatus: 'REFUNDED', orderStatus: 'DELIVERED' });
  });

  it('raises a critical alert when approval arrives after local cancellation', () => {
    expect(
      decideMercadoPagoTransition({
        currentPaymentStatus: 'CANCELLED',
        currentOrderStatus: 'CANCELLED',
        mapped: 'PAID',
      }),
    ).toEqual({ kind: 'ALERT', code: 'PAID_AFTER_LOCAL_FINAL_STATE', priority: 'CRITICAL' });
  });
});

describe('Mercado Pago transition matrix: desfechos sem pagamento', () => {
  it('cancela o pedido quando o Pix vence', () => {
    expect(
      decideMercadoPagoTransition({
        currentPaymentStatus: 'PENDING',
        currentOrderStatus: 'AWAITING_PAYMENT',
        mapped: 'EXPIRED',
      }),
    ).toEqual({
      kind: 'TRANSITION',
      paymentStatus: 'FAILED',
      orderStatus: 'CANCELLED',
      reasonCode: 'PROVIDER_EXPIRED',
    });
  });

  it('ignora o vencimento confirmado depois de o pedido já ter sido encerrado', () => {
    expect(
      decideMercadoPagoTransition({
        currentPaymentStatus: 'FAILED',
        currentOrderStatus: 'CANCELLED',
        mapped: 'EXPIRED',
      }),
    ).toEqual({ kind: 'NOOP' });
  });

  it('transforma contestação e estorno parcial em alerta crítico', () => {
    expect(
      decideMercadoPagoTransition({
        currentPaymentStatus: 'PAID',
        currentOrderStatus: 'DELIVERED',
        mapped: 'CHARGED_BACK',
      }),
    ).toEqual({ kind: 'ALERT', code: 'CHARGEBACK', priority: 'CRITICAL' });
    expect(
      decideMercadoPagoTransition({
        currentPaymentStatus: 'PAID',
        currentOrderStatus: 'DELIVERED',
        mapped: 'PARTIALLY_REFUNDED',
      }),
    ).toEqual({ kind: 'ALERT', code: 'PARTIAL_REFUND', priority: 'CRITICAL' });
  });
});
