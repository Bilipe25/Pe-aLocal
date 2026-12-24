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
import { getDb } from '@/server/database/client';
import { getStoreAvailabilityStateForTenant } from '@/server/services/store-availability.service';
import type { PublicStoreSchedulingDto } from '@/types/storefront';

type SchedulingClient = Pick<
  Prisma.TransactionClient,
  'store' | 'order' | 'platformBillingSettings'
>;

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
  const allSlots = canScheduleOrders(availability, settings)
    ? listScheduledOrderSlots(calendar, settings, now)
    : [];
  const slots = await withoutFullSlots(tenantId, storeId, allSlots, settings, options.client);

  return { availability, settings, calendar, canSchedule: slots.length > 0, slots };
}

/**
 * Remove os horários que já têm o máximo de pedidos agendados. Dentro da
 * transação Serializable do pedido, esta contagem impede dois clientes de
 * levarem a última vaga ao mesmo tempo (um deles recebe novo orçamento).
 */
async function withoutFullSlots(
  tenantId: string,
  storeId: string,
  slots: ScheduledOrderSlot[],
  settings: StoreSchedulingSettings,
  client?: SchedulingClient,
) {
  const limit = settings.maxOrdersPerSlot;
  if (!limit || slots.length === 0) return slots;
  const groups = await (client ?? getDb()).order.groupBy({
    by: ['scheduledFor'],
    where: {
      tenantId,
      storeId,
      status: { not: 'CANCELLED' },
      scheduledFor: {
        gte: slots[0]!.startsAt,
        lte: slots[slots.length - 1]!.startsAt,
      },
    },
    _count: { _all: true },
  });
  const taken = new Map(
    groups
      .filter((group) => group.scheduledFor)
      .map((group) => [group.scheduledFor!.getTime(), group._count._all]),
  );
  return slots.filter((slot) => (taken.get(slot.startsAt.getTime()) ?? 0) < limit);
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
