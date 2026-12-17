/**
 * Taxa de entrega por distância.
 *
 * A distância é em linha reta (fórmula de haversine) entre o ponto de saída
 * da loja e o CEP do cliente. É uma aproximação: o trajeto real costuma ser
 * um pouco maior, e o lojista compensa isso no valor por km.
 */
export interface Coordinates {
  latitude: number;
  longitude: number;
}

const EARTH_RADIUS_METERS = 6_371_000;

export function isValidCoordinates(
  value: { latitude?: number | null; longitude?: number | null } | null | undefined,
): value is Coordinates {
  return (
    typeof value?.latitude === 'number' &&
    typeof value.longitude === 'number' &&
    Number.isFinite(value.latitude) &&
    Number.isFinite(value.longitude) &&
    Math.abs(value.latitude) <= 90 &&
    Math.abs(value.longitude) <= 180 &&
    !(value.latitude === 0 && value.longitude === 0)
  );
}

export function distanceInMeters(from: Coordinates, to: Coordinates): number {
  const toRadians = (degrees: number) => (degrees * Math.PI) / 180;
  const deltaLatitude = toRadians(to.latitude - from.latitude);
  const deltaLongitude = toRadians(to.longitude - from.longitude);
  const a =
    Math.sin(deltaLatitude / 2) ** 2 +
    Math.cos(toRadians(from.latitude)) *
      Math.cos(toRadians(to.latitude)) *
      Math.sin(deltaLongitude / 2) ** 2;
  return Math.round(2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(a))));
}

/** Km cobrados: arredonda para cima em décimos (1,23 km vira 1,3 km). */
export function billableKilometers(meters: number): number {
  return Math.ceil(Math.max(0, meters) / 100) / 10;
}

export function distanceDeliveryFee(input: {
  meters: number;
  baseFee: number;
  feePerKm: number;
}): number {
  return input.baseFee + Math.round(input.feePerKm * billableKilometers(input.meters));
}

/** "3,2 km" — rótulo exibido no checkout e no pedido. */
export function formatKilometers(meters: number): string {
  return `${billableKilometers(meters).toLocaleString('pt-BR', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })} km`;
}
