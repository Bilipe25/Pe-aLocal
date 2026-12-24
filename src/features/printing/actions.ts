'use server';

import { revalidatePath } from 'next/cache';
import type { z } from 'zod';

import { isStoreFeatureAvailable } from '@/domain/entitlements/store-features';
import {
  claimPrintSchema,
  finishPrintSchema,
  printSettingsSchema,
  printStationSchema,
  reservePosTicketSchema,
  printCopiesSchema,
  type PrintSettingsInput,
  type PrintStationInput,
} from '@/schemas/order-printing';
import { requireTenantStoreAccess } from '@/server/auth';
import { actionError, actionSuccess, ValidationError } from '@/server/errors';
import { Permission } from '@/server/permissions';
import * as printing from '@/server/services/order-printing.service';
import { requireActiveStoreContext } from '@/server/services/store-context.service';

function parseInput<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input);
  if (parsed.success) return parsed.data;
  throw new ValidationError(
    parsed.error.issues[0]?.message ?? 'Os dados de impressão são inválidos.',
    parsed.error.issues.map((issue) => ({ field: issue.path.join('.'), message: issue.message })),
  );
}

async function requirePrintingContext() {
  const context = await requireActiveStoreContext(Permission.VIEW_ORDER_DETAILS);
  return {
    tenantId: context.session.tenantId,
    storeId: context.store.id,
    storeName: context.store.name,
    timeZone: context.store.timeZone,
    tenantRole: context.session.tenantRole,
    permissionOverrides: context.session.permissionOverrides,
    autoPrintIncluded: isStoreFeatureAvailable(context.store.entitlement ?? {}, 'orderPrinting'),
  };
}

export async function savePrintSettingsAction(storeId: string, rawInput: PrintSettingsInput) {
  try {
    const input = parseInput(printSettingsSchema, rawInput);
    const { session, store } = await requireTenantStoreAccess(
      storeId,
      Permission.MANAGE_ORDER_PRINTING,
    );
    const settings = await printing.savePrintSettings(
      {
        tenantId: session.tenantId,
        storeId: store.id,
        userId: session.userId,
        autoPrintIncluded: await printing.isAutoPrintIncluded({
          tenantId: session.tenantId,
          storeId: store.id,
        }),
      },
      input,
    );
    revalidatePath(`/dashboard/stores/${store.id}/printing`);
    return actionSuccess(settings);
  } catch (error) {
    return actionError(error);
  }
}

export async function setPrintStationAction(storeId: string, rawInput: PrintStationInput) {
  try {
    const input = parseInput(printStationSchema, rawInput);
    const { session, store } = await requireTenantStoreAccess(
      storeId,
      Permission.MANAGE_ORDER_PRINTING,
    );
    const settings = await printing.setPrintStation(
      { tenantId: session.tenantId, storeId: store.id, userId: session.userId },
      input,
    );
    revalidatePath(`/dashboard/stores/${store.id}/printing`);
    return actionSuccess(settings);
  } catch (error) {
    return actionError(error);
  }
}

export async function claimNextPrintAction(rawInput: unknown) {
  try {
    const input = parseInput(claimPrintSchema, rawInput);
    const context = await requirePrintingContext();
    // Outra aba trocou de loja: este computador continua escolhido na loja dele.
    if (context.storeId !== input.storeId) return actionSuccess({ state: 'PAUSED' as const });
    return actionSuccess(await printing.claimNextPrint(context, input.stationId));
  } catch (error) {
    return actionError(error);
  }
}

export async function finishPrintAction(rawInput: unknown) {
  try {
    const input = parseInput(finishPrintSchema, rawInput);
    // Pela loja da folha, e não pela ativa: ela pode ter mudado durante a impressão.
    const { session, store } = await requireTenantStoreAccess(
      input.storeId,
      Permission.VIEW_ORDER_DETAILS,
    );
    return actionSuccess(
      await printing.finishPrint({ tenantId: session.tenantId, storeId: store.id }, input),
    );
  } catch (error) {
    return actionError(error);
  }
}

export async function reservePosTicketAction(rawInput: unknown) {
  try {
    const input = parseInput(reservePosTicketSchema, rawInput);
    return actionSuccess(await printing.reservePosTicket(await requirePrintingContext(), input));
  } catch (error) {
    return actionError(error);
  }
}

export async function getPrintAlertsAction() {
  try {
    return actionSuccess(await printing.getPrintAlerts(await requirePrintingContext()));
  } catch (error) {
    return actionError(error);
  }
}

export async function printManuallyAction(rawInput: unknown) {
  try {
    const input = parseInput(printCopiesSchema, rawInput);
    return actionSuccess(await printing.printManually(await requirePrintingContext(), input));
  } catch (error) {
    return actionError(error);
  }
}

export async function dismissPrintAlertAction(rawInput: unknown) {
  try {
    const input = parseInput(printCopiesSchema, rawInput);
    return actionSuccess(await printing.dismissPrintAlert(await requirePrintingContext(), input));
  } catch (error) {
    return actionError(error);
  }
}
