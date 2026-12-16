import { describe, expect, it } from 'vitest';

import {
  billableKilometers,
  distanceDeliveryFee,
  distanceInMeters,
  formatKilometers,
  isValidCoordinates,
} from '@/domain/delivery/distance-fee';
import { storefrontDeliveryOffer } from '@/domain/delivery/storefront-offer';

describe('taxa de entrega por km', () => {
  it('mede a distância em linha reta entre dois pontos', () => {
    // Praça da Sé → Av. Paulista (MASP), São Paulo: cerca de 2,9 km.
    const meters = distanceInMeters(
      { latitude: -23.55052, longitude: -46.633308 },
      { latitude: -23.561414, longitude: -46.655881 },
    );
    expect(meters).toBeGreaterThan(2_500);
    expect(meters).toBeLessThan(3_000);
  });

  it('arredonda os km para cima em décimos e soma a taxa de saída', () => {
    expect(billableKilometers(1_230)).toBe(1.3);
    expect(billableKilometers(2_000)).toBe(2);
    expect(distanceDeliveryFee({ meters: 3_150, baseFee: 300, feePerKm: 150 })).toBe(300 + 480);
    expect(formatKilometers(3_150)).toBe('3,2 km');
  });

  it('recusa coordenadas vazias ou fora do globo', () => {
    expect(isValidCoordinates({ latitude: -23.5, longitude: -46.6 })).toBe(true);
    expect(isValidCoordinates({ latitude: 0, longitude: 0 })).toBe(false);
    expect(isValidCoordinates({ latitude: null, longitude: -46.6 })).toBe(false);
    expect(isValidCoordinates({ latitude: 95, longitude: 10 })).toBe(false);
  });
});

describe('entrega no cardápio conforme o modo', () => {
  const zones = [{ fee: 700 }, { fee: 500 }];

  it('por região exige ao menos uma região', () => {
    expect(storefrontDeliveryOffer({ deliveryEnabled: true }, zones)).toEqual({
      deliveryEnabled: true,
      minDeliveryFee: 500,
    });
    expect(storefrontDeliveryOffer({ deliveryEnabled: true }, [])).toEqual({
      deliveryEnabled: false,
      minDeliveryFee: null,
    });
  });

  it('fixa e por km funcionam sem regiões', () => {
    expect(
      storefrontDeliveryOffer(
        { deliveryEnabled: true, deliveryFeeMode: 'FIXED', deliveryFixedFee: 800 },
        [],
      ),
    ).toEqual({ deliveryEnabled: true, minDeliveryFee: 800 });
    expect(
      storefrontDeliveryOffer(
        { deliveryEnabled: true, deliveryFeeMode: 'DISTANCE', deliveryBaseFee: 300 },
        [],
      ),
    ).toEqual({ deliveryEnabled: true, minDeliveryFee: 300 });
    expect(
      storefrontDeliveryOffer({ deliveryEnabled: false, deliveryFeeMode: 'FIXED' }, []),
    ).toEqual({
      deliveryEnabled: false,
      minDeliveryFee: null,
    });
  });
});
