import { describe, expect, it } from 'vitest';

import {
  describePaymentCollectionOnCompletion,
  formatPaymentCollection,
  getPaymentCollection,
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
