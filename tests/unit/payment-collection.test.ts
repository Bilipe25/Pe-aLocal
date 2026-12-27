import { describe, expect, it } from 'vitest';

import {
  describePaymentCollectionOnCompletion,
  formatPaymentCollection,
  getPaymentCollection,
  getPaymentLine,
} from '@/domain/orders/payment-collection';

// Intl separa "R$" do valor com espaço não separável.
const plain = (value: string) => value.replace(/ /g, ' ');

describe('cobrança na entrega', () => {
  it('calcula o troco a levar no dinheiro', () => {
    const collection = getPaymentCollection({
      paymentMethod: 'CASH',
      paymentStatus: 'PENDING',
      total: 3990,
      changeFor: 5000,
    });

    expect(collection).toEqual({ method: 'CASH', amount: 3990, changeFor: 5000, change: 1010 });
    expect(plain(formatPaymentCollection(collection!))).toBe(
      'Receber R$ 39,90 · levar troco de R$ 10,10',
    );
  });

  it('trata troco ausente ou menor que o total como sem troco', () => {
    for (const changeFor of [null, undefined, 3990, 1000]) {
      const collection = getPaymentCollection({
        paymentMethod: 'CASH',
        paymentStatus: 'PENDING',
        total: 3990,
        changeFor,
      });
      expect(collection).toMatchObject({ changeFor: null, change: 0 });
      expect(plain(formatPaymentCollection(collection!))).toBe('Receber R$ 39,90 · sem troco');
      expect(plain(describePaymentCollectionOnCompletion(collection!))).toBe(
        'Receba R$ 39,90 em dinheiro, sem troco. Ao concluir, o pagamento fica registrado como recebido.',
      );
    }
  });

  it('pede a maquininha no cartão na entrega', () => {
    const collection = getPaymentCollection({
      paymentMethod: 'CARD_ON_DELIVERY',
      paymentStatus: 'PENDING',
      total: 3990,
    });

    expect(plain(formatPaymentCollection(collection!))).toBe('Cobrar R$ 39,90 no cartão');
  });

  it('não cobra o que já foi pago nem Pix', () => {
    expect(
      getPaymentCollection({ paymentMethod: 'CASH', paymentStatus: 'PAID', total: 3990 }),
    ).toBeNull();
    expect(
      getPaymentCollection({ paymentMethod: 'PIX', paymentStatus: 'PENDING', total: 3990 }),
    ).toBeNull();
  });
});

describe('linha de pagamento do cartão', () => {
  type Order = Parameters<typeof getPaymentLine>[0];
  const line = (overrides: Partial<Order>) =>
    plain(
      getPaymentLine({
        paymentMethod: 'CASH',
        paymentStatus: 'PENDING',
        modality: 'DELIVERY',
        ...overrides,
      }).text,
    );

  it('dinheiro com e sem troco', () => {
    expect(line({ change: 700 })).toBe('Dinheiro · troco de R$ 7,00');
    expect(line({ change: null })).toBe('Dinheiro · sem troco');
    expect(line({ modality: 'DINE_IN' })).toBe('Dinheiro · receber na mesa');
  });

  it('cartão diz onde receber', () => {
    expect(line({ paymentMethod: 'CARD_ON_DELIVERY' })).toBe('Cartão · receber na entrega');
    expect(line({ paymentMethod: 'CARD_IN_PERSON', modality: 'PICKUP' })).toBe(
      'Cartão · receber no balcão',
    );
  });

  it('Pix só pede conferência quando o cliente avisou que pagou', () => {
    expect(line({ paymentMethod: 'PIX' })).toBe('Aguardando Pix');
    expect(line({ paymentMethod: 'PIX', paymentStatus: 'CUSTOMER_REPORTED_PAID' })).toBe(
      'Pix para conferir',
    );
    expect(line({ paymentMethod: 'PIX', paymentStatus: 'PAID' })).toBe('Pago no Pix');
    expect(line({ paymentStatus: 'PAID', change: 700 })).toBe('Pago em dinheiro');
  });
});
