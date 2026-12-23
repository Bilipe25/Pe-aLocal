import { describe, expect, it } from 'vitest';

import {
  chargedDeliveryFee,
  isPendingFulfillmentIssue,
  resolveCartFulfillment,
  type CartFulfillmentOptions,
} from '@/features/storefront/cart-fulfillment';
import { readLastFulfillment, writeLastFulfillment } from '@/lib/checkout/last-fulfillment';
import type { CheckoutQuoteAdjustmentDto } from '@/types/storefront';

const zone = (id: string, fee: number) => ({
  id,
  name: id,
  fee,
  estimatedTime: null,
  minOrderValue: null,
});
const options: CartFulfillmentOptions = {
  deliveryEnabled: true,
  pickupEnabled: true,
  deliveryFeeMode: 'ZONES',
  deliveryZones: [zone('longe', 800), zone('centro', 500)],
  minDeliveryFee: 500,
  minOrderValue: 0,
  estimatedTime: '25–35 min',
  pickupAddress: null,
  pickupMapHref: null,
};

describe('resolveCartFulfillment', () => {
  it('começa em entrega e pede o bairro, calculando com a região mais barata', () => {
    expect(resolveCartFulfillment(options, null)).toMatchObject({
      modality: 'DELIVERY',
      zone: null,
      needsZone: true,
      quoteZoneId: 'centro',
      knownFee: 500,
    });
  });

  it('mantém o bairro guardado durante a retirada, sem enviá-lo ao cálculo', () => {
    const choice = { modality: 'PICKUP' as const, deliveryZoneId: 'longe' };
    expect(resolveCartFulfillment(options, choice)).toMatchObject({
      modality: 'PICKUP',
      zone: { id: 'longe' },
      needsZone: false,
      quoteZoneId: null,
      knownFee: 0,
    });
  });

  it('descarta bairro que a loja não atende mais', () => {
    const choice = { modality: 'DELIVERY' as const, deliveryZoneId: 'fechado' };
    expect(resolveCartFulfillment(options, choice)).toMatchObject({ zone: null, needsZone: true });
  });

  it('ignora a escolha guardada quando a loja só tem o outro modo', () => {
    const pickup = { modality: 'PICKUP' as const, deliveryZoneId: null };
    expect(resolveCartFulfillment({ ...options, pickupEnabled: false }, pickup).modality).toBe(
      'DELIVERY',
    );
    expect(resolveCartFulfillment({ ...options, deliveryEnabled: false }, null).modality).toBe(
      'PICKUP',
    );
  });

  it('taxa única não pede bairro; por distância a taxa espera o CEP', () => {
    const base = { ...options, deliveryZones: [], minDeliveryFee: 600 };
    expect(resolveCartFulfillment({ ...base, deliveryFeeMode: 'FIXED' }, null)).toMatchObject({
      needsZone: false,
      quoteZoneId: null,
      knownFee: 600,
    });
    expect(resolveCartFulfillment({ ...base, deliveryFeeMode: 'DISTANCE' }, null)).toMatchObject({
      needsZone: false,
      feeDependsOnAddress: true,
      knownFee: 0,
    });
  });
});

describe('taxa e pendências', () => {
  it('desconta o frete grátis da taxa, sem mexer nos outros descontos', () => {
    const adjustments = [
      { type: 'FREE_DELIVERY', amount: 500 },
      { type: 'CART_DISCOUNT', amount: 300 },
    ] as unknown as CheckoutQuoteAdjustmentDto[];
    expect(chargedDeliveryFee({ deliveryFee: 500, adjustments })).toEqual({ fee: 0, waived: 500 });
    expect(chargedDeliveryFee({ deliveryFee: 500 })).toEqual({ fee: 500, waived: 0 });
  });

  it('só esconde o que ainda falta escolher; cupom e loja continuam avisando', () => {
    const missing = { needsZone: true, feeDependsOnAddress: false };
    const distance = { needsZone: false, feeDependsOnAddress: true };
    const ready = { needsZone: false, feeDependsOnAddress: false };
    expect(isPendingFulfillmentIssue('OUTSIDE_DELIVERY_AREA', missing)).toBe(true);
    expect(isPendingFulfillmentIssue('COUPON_INVALID', missing)).toBe(false);
    expect(isPendingFulfillmentIssue('DELIVERY_ZONE_REQUIRED', distance)).toBe(true);
    expect(isPendingFulfillmentIssue('MIN_ORDER_NOT_REACHED', distance)).toBe(false);
    expect(isPendingFulfillmentIssue('OUTSIDE_DELIVERY_AREA', ready)).toBe(false);
    expect(isPendingFulfillmentIssue('DELIVERY_ZONE_REQUIRED', ready)).toBe(false);
  });
});

describe('último jeito de receber', () => {
  it('guarda só modo e região, e ignora conteúdo estranho', () => {
    const data = new Map<string, string>();
    const storage = {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => void data.set(key, value),
    };
    expect(readLastFulfillment('store', storage)).toBeNull();
    writeLastFulfillment('store', { modality: 'DELIVERY', deliveryZoneId: 'centro' }, storage);
    expect([...data.values()]).toEqual(['{"modality":"DELIVERY","deliveryZoneId":"centro"}']);
    expect(readLastFulfillment('store', storage)).toEqual({
      modality: 'DELIVERY',
      deliveryZoneId: 'centro',
    });
    expect(readLastFulfillment('outra', storage)).toBeNull();
    for (const key of [...data.keys()]) data.set(key, '{"modality":"DINE_IN"}');
    expect(readLastFulfillment('store', storage)).toBeNull();
    for (const key of [...data.keys()]) data.set(key, '{quebrado');
    expect(readLastFulfillment('store', storage)).toBeNull();
  });
});
