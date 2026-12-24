import 'server-only';

import type { Prisma } from '@prisma/client';

import {
  BILLING_TIME_ZONE,
  dateToBillingDay,
  storePauseStartsOn,
} from '@/domain/billing/invoice-dates';
import {
  evaluateEffectiveStoreAvailability,
  storeWallTimeAsUtc,
  toPublicStoreAvailabilityInput,
  type EffectiveStoreAvailability,
  type PublicStoreAvailabilityInput,
  type StoreAvailabilityInput,
} from '@/features/stores/availability';
import { schedulingSettingsFromRow } from '@/features/stores/scheduling';
import { getDb } from '@/server/database/client';
import { toAutoPause } from '@/server/services/store-billing-transaction';
import { getStoreReadinessStateForTenant } from '@/server/services/store-readiness.service';

type AvailabilityClient = Pick<Prisma.TransactionClient, 'store' | 'platformBillingSettings'>;

/**
 * Início da pausa por mensalidade atrasada. Lido a cada pedido, dentro da mesma
 * transação: não depende da tarefa agendada nem de cache. Loja sem atraso não
 * paga consulta a mais.
 */
async function getOnHoldFrom(pausesOn: Date | null | undefined, client?: AvailabilityClient) {
  if (!pausesOn) return null;
  const settings = await (client ?? getDb()).platformBillingSettings.findUnique({
    where: { id: 'default' },
    select: { autoPauseEnabled: true, autoPauseEnabledOn: true },
  });
  const startsOn = settings
    ? storePauseStartsOn(dateToBillingDay(pausesOn), toAutoPause(settings))
    : null;
  return startsOn ? storeWallTimeAsUtc(startsOn, '00:00', BILLING_TIME_ZONE).toISOString() : null;
}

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
    onHoldFrom: await getOnHoldFrom(snapshot.subscription?.pausesOn, options.client),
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
