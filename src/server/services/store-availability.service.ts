import 'server-only';

import type { Prisma } from '@prisma/client';

import { subscriptionAccessEndsAt } from '@/domain/billing/subscription';

import {
  evaluateEffectiveStoreAvailability,
  toPublicStoreAvailabilityInput,
  type EffectiveStoreAvailability,
  type PublicStoreAvailabilityInput,
  type StoreAvailabilityInput,
} from '@/features/stores/availability';
import { schedulingSettingsFromRow } from '@/features/stores/scheduling';
import { getStoreReadinessStateForTenant } from '@/server/services/store-readiness.service';

type AvailabilityClient = Pick<Prisma.TransactionClient, 'store'>;

export async function getEffectiveStoreAvailabilityForTenant(
  tenantId: string,
  storeId: string,
  options: { now?: Date; client?: AvailabilityClient } = {},
): Promise<EffectiveStoreAvailability> {
  const { availability } = await getStoreAvailabilityStateForTenant(tenantId, storeId, options);
  return availability;
}

export async function getStoreAvailabilityStateForTenant(
  tenantId: string,
  storeId: string,
  options: { now?: Date; client?: AvailabilityClient } = {},
) {
  const { snapshot, readiness } = await getStoreReadinessStateForTenant(
    tenantId,
    storeId,
    options.client,
  );

  const input: StoreAvailabilityInput = {
    tenantStatus: snapshot.tenant.status,
    billingLockedAt: subscriptionAccessEndsAt(snapshot.subscription ?? null)?.toISOString() ?? null,
    storeStatus: snapshot.status,
    isActive: snapshot.isActive,
    isReady: readiness.isReady,
    timeZone: snapshot.timeZone,
    openingHours: snapshot.openingHours,
    scheduleExceptions: snapshot.scheduleExceptions,
  };
  const availability = evaluateEffectiveStoreAvailability(input, options.now);

  return { snapshot, readiness, input, availability };
}

/**
 * Entradas da disponibilidade sem avaliar o relógio. Podem ser cacheadas junto
 * com a vitrine estática; o cliente avalia aberto/fechado com o horário atual.
 */
export async function getPublicStoreAvailabilityInputForTenant(
  tenantId: string,
  storeId: string,
  options: { now?: Date; client?: AvailabilityClient } = {},
): Promise<PublicStoreAvailabilityInput> {
  const { input, snapshot } = await getStoreAvailabilityStateForTenant(tenantId, storeId, options);
  return {
    ...toPublicStoreAvailabilityInput(input, options.now),
    scheduling: schedulingSettingsFromRow(snapshot.settings),
  };
}

export const StoreAvailabilityService = {
  getForTenant: getEffectiveStoreAvailabilityForTenant,
  getStateForTenant: getStoreAvailabilityStateForTenant,
} as const;
