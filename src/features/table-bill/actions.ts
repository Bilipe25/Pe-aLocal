'use server';

import { revalidatePath } from 'next/cache';

import type {
  RegisterTablePaymentInput,
  TablePaymentInput,
  TableServiceSettingsInput,
  UpdateTableBillInput,
} from '@/schemas/table-bill';
import { actionError, actionSuccess } from '@/server/errors';
import * as billService from '@/server/services/table-bill.service';
import { saveTableServiceSettings } from '@/server/services/table-service-settings.service';

/** Conta da mesa no Salão. Cada ação confere a loja e a permissão de receber. */

export async function updateTableBillAction(storeId: string, input: UpdateTableBillInput) {
  try {
    return actionSuccess(
      await billService.updateTableBill(await billService.requireCashier(storeId), input),
    );
  } catch (error) {
    return actionError(error);
  }
}

export async function registerTablePaymentAction(
  storeId: string,
  input: RegisterTablePaymentInput,
) {
  try {
    return actionSuccess(
      await billService.registerTablePayment(await billService.requireCashier(storeId), input),
    );
  } catch (error) {
    return actionError(error);
  }
}

export async function confirmTablePaymentAction(storeId: string, input: TablePaymentInput) {
  try {
    return actionSuccess(
      await billService.confirmTablePayment(await billService.requireCashier(storeId), input),
    );
  } catch (error) {
    return actionError(error);
  }
}

export async function cancelTablePaymentAction(storeId: string, input: TablePaymentInput) {
  try {
    return actionSuccess(
      await billService.cancelTablePayment(await billService.requireCashier(storeId), input),
    );
  } catch (error) {
    return actionError(error);
  }
}

export async function saveTableServiceSettingsAction(
  storeId: string,
  input: TableServiceSettingsInput,
) {
  try {
    const settings = await saveTableServiceSettings(storeId, input);
    revalidatePath(`/dashboard/stores/${encodeURIComponent(storeId)}/waiter`);
    return actionSuccess(settings);
  } catch (error) {
    return actionError(error);
  }
}
