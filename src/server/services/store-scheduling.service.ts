import 'server-only';

import type { Prisma } from '@prisma/client';

import {
  canScheduleOrders,
  listScheduledOrderSlots,
  schedulingSettingsFromRow,
  type ScheduledOrderSlot,
  type SchedulingCalendarInput,
  type StoreSchedulingSettings,
} from '@/features/stores/scheduling';
import type { EffectiveStoreAvailability } from '@/features/stores/availability';
import { getStoreAvailabilityStateForTenant } from '@/server/services/store-availability.service';
import type { PublicStoreSchedulingDto } from '@/types/storefront';

type SchedulingClient = Pick<Prisma.TransactionClient, 'store'>;

export interface StoreSchedulingState {
  availability: EffectiveStoreAvailability;
  settings: StoreSchedulingSettings;
  calendar: SchedulingCalendarInput;
  /** Recurso ligado, estado da loja permite e há ao menos um horário livre. */
  canSchedule: boolean;
  slots: ScheduledOrderSlot[];
}

export async function getStoreSchedulingStateForTenant(
  tenantId: string,
  storeId: string,
  options: { now?: Date; client?: SchedulingClient } = {},
): Promise<StoreSchedulingState> {
  const now = options.now ?? new Date();
  const { snapshot, availability } = await getStoreAvailabilityStateForTenant(tenantId, storeId, {
    now,
    client: options.client,
  });
  const settings = schedulingSettingsFromRow(snapshot.settings);
  const calendar: SchedulingCalendarInput = {
    timeZone: snapshot.timeZone,
    openingHours: snapshot.openingHours,
    scheduleExceptions: snapshot.scheduleExceptions,
  };
  const slots = canScheduleOrders(availability, settings)
    ? listScheduledOrderSlots(calendar, settings, now)
    : [];

  return { availability, settings, calendar, canSchedule: slots.length > 0, slots };
}

export function toPublicStoreScheduling(state: StoreSchedulingState): PublicStoreSchedulingDto {
  return {
    available: state.canSchedule,
    timeZone: state.calendar.timeZone,
    slotMinutes: state.settings.slotMinutes,
    slots: state.slots.map((slot) => ({
      startsAt: slot.startsAt.toISOString(),
      endsAt: slot.endsAt.toISOString(),
      localDate: slot.localDate,
    })),
  };
}
