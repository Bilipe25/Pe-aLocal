'use server';

import { revalidatePath } from 'next/cache';
import type { z } from 'zod';

import { hideClosedDaySales, hideViewSales } from '@/domain/store-day/visibility';
import { actionError, actionSuccess, ValidationError, type ActionResult } from '@/server/errors';
import { hasTenantPermission, Permission } from '@/server/permissions';
import { requireActiveStoreContext } from '@/server/services/store-context.service';
import type { DayActor } from '@/server/services/store-day-context';
import { setDayClosingEnabled } from '@/server/services/store-day-settings.service';
import * as storeDay from '@/server/services/store-day.service';
import {
  notifyAfterCommit,
  syncClosingNotifications,
} from '@/server/services/store-notification-sources.service';
import type {
  ClosedDayDto,
  CloseDayResult,
  CourierShiftDto,
  StoreDayView,
} from '@/types/store-day';

import * as schemas from './schemas';

/** Permissão e loja são conferidas aqui: a loja da tela precisa ser a ativa. */
async function run<T extends { storeId: string }, R>(
  permission: Permission,
  schema: z.ZodType<T>,
  input: unknown,
  operation: (actor: DayActor, data: T, seesSales: boolean) => Promise<R>,
): Promise<ActionResult<R>> {
  try {
    const parsed = schema.safeParse(input);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? 'Confira os dados informados.');
    }
    const { session, store } = await requireActiveStoreContext(permission, parsed.data.storeId);
    const actor = { tenantId: session.tenantId, storeId: store.id, userId: session.userId };
    const seesSales = hasTenantPermission(session, Permission.VIEW_BASIC_REPORTS);
    return actionSuccess(await operation(actor, parsed.data, seesSales));
  } catch (error) {
    return actionError(error);
  }
}

export async function getStoreDayAction(input: unknown): Promise<ActionResult<StoreDayView>> {
  return run(
    Permission.CLOSE_STORE_DAY,
    schemas.viewSchema,
    input,
    async (actor, { date }, seesSales) => {
      const view = await storeDay.getStoreDayView(actor, date);
      return seesSales ? view : hideViewSales(view);
    },
  );
}

export async function getClosedDayAction(input: unknown): Promise<ActionResult<ClosedDayDto>> {
  return run(
    Permission.CLOSE_STORE_DAY,
    schemas.daySchema,
    input,
    async (actor, { date }, seesSales) => {
      const day = await storeDay.getClosedDay(actor, date);
      return seesSales ? day : hideClosedDaySales(day);
    },
  );
}

export async function setOpeningFloatAction(input: unknown): Promise<ActionResult<void>> {
  return run(Permission.CLOSE_STORE_DAY, schemas.openingSchema, input, (actor, data) =>
    storeDay.setOpeningFloat(actor, data),
  );
}

/** O atendente lança, mas a resposta não traz nenhum total. */
export async function registerCashMovementAction(input: unknown): Promise<ActionResult<void>> {
  return run(Permission.REGISTER_CASH_MOVEMENT, schemas.movementSchema, input, (actor, data) =>
    storeDay.registerCashMovement(actor, data),
  );
}

export async function undoCashMovementAction(input: unknown): Promise<ActionResult<void>> {
  return run(Permission.CLOSE_STORE_DAY, schemas.undoMovementSchema, input, (actor, data) =>
    storeDay.undoCashMovement(actor, data),
  );
}

export async function closeStoreDayAction(input: unknown): Promise<ActionResult<CloseDayResult>> {
  const result = await run(
    Permission.CLOSE_STORE_DAY,
    schemas.closeSchema,
    input,
    (actor, data, seesSales) =>
      storeDay.closeStoreDay(actor, data).then(async (closed) => {
        if (closed.status !== 'CHANGED') {
          const { tenantId, storeId } = actor;
          await notifyAfterCommit(async (db) => {
            const notice = await storeDay.getStoreDayNotice({ tenantId, storeId });
            return syncClosingNotifications(db, { tenantId, storeId }, notice?.forgotten ?? []);
          });
        } else if (!seesSales) {
          return { ...closed, view: hideViewSales(closed.view) };
        }
        return closed;
      }),
  );
  if (result.success && result.data.status !== 'CHANGED') revalidatePath('/dashboard');
  return result;
}

export async function addDayAdjustmentAction(input: unknown): Promise<ActionResult<void>> {
  return run(Permission.CLOSE_STORE_DAY, schemas.adjustmentSchema, input, (actor, data) =>
    storeDay.addDayAdjustment(actor, data),
  );
}

export async function getCourierShiftAction(
  input: unknown,
): Promise<ActionResult<CourierShiftDto>> {
  return run(Permission.CLOSE_STORE_DAY, schemas.shiftSchema, input, (actor, { shiftId }) =>
    storeDay.getCourierShift(actor, shiftId),
  );
}

export async function payCourierFromDrawerAction(input: unknown): Promise<ActionResult<void>> {
  return run(Permission.CLOSE_STORE_DAY, schemas.payCourierSchema, input, (actor, data) =>
    storeDay.payCourierFromDrawer(actor, data),
  );
}

/** Chave da loja. Só o Super Admin liga, durante o piloto. */
export async function setDayClosingEnabledAction(
  tenantId: string,
  storeId: string,
  enabled: boolean,
): Promise<ActionResult<void>> {
  try {
    await setDayClosingEnabled(tenantId, storeId, enabled === true);
    revalidatePath(`/admin/tenants/${tenantId}/stores/${storeId}/customization`);
    revalidatePath('/dashboard', 'layout');
    return actionSuccess(undefined);
  } catch (error) {
    return actionError(error);
  }
}
