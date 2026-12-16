import 'server-only';

import { isValidCoordinates, type Coordinates } from '@/domain/delivery/distance-fee';
import { getDb } from '@/server/database/client';
import type { Prisma } from '@prisma/client';

/**
 * Coordenadas aproximadas de um CEP, para a taxa de entrega por km.
 *
 * Só o CEP sai do sistema (nunca rua, número ou nome do cliente). O resultado
 * fica guardado em `postal_code_geocodes`: um CEP consultado uma vez não é
 * consultado de novo. CEP não encontrado é guardado como vazio e só é tentado
 * outra vez depois de NEGATIVE_CACHE_DAYS.
 */
const NEGATIVE_CACHE_DAYS = 7;
const PROVIDER_TIMEOUT_MS = 4_000;

type Provider = {
  name: string;
  lookup: (postalCode: string) => Promise<Coordinates | null>;
};

function parseCoordinate(value: unknown): number | null {
  const parsed = typeof value === 'string' ? Number(value) : value;
  return typeof parsed === 'number' && Number.isFinite(parsed) ? parsed : null;
}

async function fetchJson(url: string): Promise<unknown> {
  const response = await fetch(url, {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
  });
  if (!response.ok) return null;
  return response.json();
}

const providers: Provider[] = [
  {
    name: 'awesomeapi',
    async lookup(postalCode) {
      const body = (await fetchJson(`https://cep.awesomeapi.com.br/json/${postalCode}`)) as {
        lat?: unknown;
        lng?: unknown;
      } | null;
      const coordinates = {
        latitude: parseCoordinate(body?.lat) ?? Number.NaN,
        longitude: parseCoordinate(body?.lng) ?? Number.NaN,
      };
      return isValidCoordinates(coordinates) ? coordinates : null;
    },
  },
  {
    name: 'brasilapi',
    async lookup(postalCode) {
      const body = (await fetchJson(`https://brasilapi.com.br/api/cep/v2/${postalCode}`)) as {
        location?: { coordinates?: { latitude?: unknown; longitude?: unknown } };
      } | null;
      const coordinates = {
        latitude: parseCoordinate(body?.location?.coordinates?.latitude) ?? Number.NaN,
        longitude: parseCoordinate(body?.location?.coordinates?.longitude) ?? Number.NaN,
      };
      return isValidCoordinates(coordinates) ? coordinates : null;
    },
  },
];

export type PostalCodeGeocodingClient = Pick<Prisma.TransactionClient, 'postalCodeGeocode'>;

/**
 * Devolve as coordenadas do CEP (8 dígitos) ou null quando nenhum serviço
 * conhece o CEP. Falha de rede não é guardada: tenta de novo na próxima vez.
 */
export async function getPostalCodeCoordinates(
  postalCode: string,
  options: { client?: PostalCodeGeocodingClient; now?: Date } = {},
): Promise<Coordinates | null> {
  const digits = postalCode.replace(/\D/g, '');
  if (!/^\d{8}$/.test(digits)) return null;
  const client = options.client ?? getDb();
  const now = options.now ?? new Date();

  const cached = await client.postalCodeGeocode.findUnique({
    where: { postalCode: digits },
    select: { latitude: true, longitude: true, updatedAt: true },
  });
  if (cached) {
    const coordinates = { latitude: cached.latitude, longitude: cached.longitude };
    if (isValidCoordinates(coordinates)) return coordinates;
    const ageMs = now.getTime() - cached.updatedAt.getTime();
    if (ageMs < NEGATIVE_CACHE_DAYS * 24 * 60 * 60 * 1000) return null;
  }

  let networkFailed = false;
  for (const provider of providers) {
    try {
      const coordinates = await provider.lookup(digits);
      if (coordinates) {
        await client.postalCodeGeocode.upsert({
          where: { postalCode: digits },
          create: { postalCode: digits, ...coordinates, source: provider.name },
          update: { ...coordinates, source: provider.name },
        });
        return coordinates;
      }
    } catch {
      networkFailed = true;
    }
  }

  if (!networkFailed) {
    await client.postalCodeGeocode.upsert({
      where: { postalCode: digits },
      create: { postalCode: digits, latitude: null, longitude: null, source: 'not-found' },
      update: { latitude: null, longitude: null, source: 'not-found' },
    });
  }
  return null;
}
