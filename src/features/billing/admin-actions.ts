'use server';

import { revalidatePath, updateTag } from 'next/cache';

import type { StorePlanKey } from '@/domain/entitlements/plans';
import { invalidateStorefront } from '@/features/admin/invalidate-storefront';
import { runStoreBillingChange } from '@/features/billing/after-billing-change';
import { parseChangeForCents } from '@/lib/storefront/checkout-change';
import { SITE_OFFER_CACHE_TAG } from '@/server/cache';
import { actionError, actionSuccess, ValidationError, type ActionResult } from '@/server/errors';
import {
  savePlatformPlan,
  setAutoPause,
  setSitePlanPrice,
  updatePlatformBillingSettings,
} from '@/server/services/platform-billing-settings.service';
import {
  setStoreBillingSituation,
  setStorePlanPrice,
} from '@/server/services/store-billing-situation.service';
import type { StoreScope } from '@/server/services/store-billing-transaction';
import {
  cancelInvoice,
  createExtraInvoice,
  extendInvoice,
  markInvoicePaid,
  rejectReportedPayment,
  undoInvoicePayment,
} from '@/server/services/store-invoice.service';

// Cada serviço confere se quem chama é Super Admin.

function text(formData: FormData, name: string) {
  const value = formData.get(name);
  return typeof value === 'string' ? value.trim() : '';
}

/** Valor em reais digitado; vazio = `null`. */
function money(formData: FormData, name: string) {
  const value = text(formData, name);
  if (!value) return null;
  const cents = parseChangeForCents(value);
  if (cents === null) {
    throw new ValidationError('Revise os campos destacados.', [
      { field: name, message: 'Informe um valor como 49,90.' },
    ]);
  }
  return cents;
}

export async function markInvoicePaidAction(invoiceId: string, formData: FormData) {
  return runStoreBillingChange(() =>
    markInvoicePaid(invoiceId, {
      paidOn: text(formData, 'paidOn'),
      paymentMethod: text(formData, 'paymentMethod'),
    }),
  );
}

export async function rejectReportedPaymentAction(invoiceId: string) {
  return runStoreBillingChange(() => rejectReportedPayment(invoiceId));
}

export async function extendInvoiceAction(invoiceId: string, formData: FormData) {
  return runStoreBillingChange(() => extendInvoice(invoiceId, { until: text(formData, 'until') }));
}

export async function cancelInvoiceAction(invoiceId: string, formData: FormData) {
  return runStoreBillingChange(() =>
    cancelInvoice(invoiceId, { reason: text(formData, 'reason') }),
  );
}

export async function undoInvoicePaymentAction(invoiceId: string, formData: FormData) {
  return runStoreBillingChange(() =>
    undoInvoicePayment(invoiceId, { reason: text(formData, 'reason') }),
  );
}

export async function createExtraInvoiceAction(scope: StoreScope, formData: FormData) {
  return runStoreBillingChange(() =>
    createExtraInvoice(scope, {
      amountCents: money(formData, 'amountCents') ?? 0,
      dueOn: text(formData, 'dueOn'),
      description: text(formData, 'description'),
    }),
  );
}

export async function setStoreTrialAction(scope: StoreScope, formData: FormData) {
  return runStoreBillingChange(async () => {
    await setStoreBillingSituation(scope, {
      situation: 'TRIAL',
      trialEndsOn: text(formData, 'trialEndsOn'),
    });
    return scope;
  });
}

export async function startStoreBillingAction(scope: StoreScope, formData: FormData) {
  return runStoreBillingChange(async () => {
    await setStoreBillingSituation(scope, {
      situation: 'ACTIVE',
      nextDueOn: text(formData, 'nextDueOn'),
    });
    return scope;
  });
}

export async function exemptStoreAction(scope: StoreScope) {
  return runStoreBillingChange(async () => {
    await setStoreBillingSituation(scope, { situation: 'EXEMPT' });
    return scope;
  });
}

export async function setStorePlanPriceAction(scope: StoreScope, formData: FormData) {
  return runStoreBillingChange(async () => {
    await setStorePlanPrice(scope, {
      planId: text(formData, 'planId'),
      agreedPriceCents: money(formData, 'agreedPriceCents'),
    });
    return scope;
  });
}

async function changeSettings(change: () => Promise<void>): Promise<ActionResult> {
  try {
    await change();
    revalidatePath('/admin', 'layout');
    return actionSuccess(undefined);
  } catch (error) {
    return actionError(error);
  }
}

export async function setAutoPauseAction(enabled: boolean) {
  return changeSettings(async () => {
    const stores = await setAutoPause(enabled === true);
    for (const store of stores) await invalidateStorefront(store);
    revalidatePath('/dashboard', 'layout');
  });
}

export async function updateBillingSettingsAction(formData: FormData) {
  return changeSettings(async () => {
    await updatePlatformBillingSettings({
      pixKeyType: text(formData, 'pixKeyType') || null,
      pixKey: text(formData, 'pixKey'),
      pixRecipientName: text(formData, 'pixRecipientName'),
      trialDays: text(formData, 'trialDays'),
      firstInvoiceDays: text(formData, 'firstInvoiceDays'),
      overdueDaysToPause: text(formData, 'overdueDaysToPause'),
    });
    updateTag(SITE_OFFER_CACHE_TAG);
  });
}

export async function setSitePlanPriceAction(key: StorePlanKey, formData: FormData) {
  return changeSettings(async () => {
    const monthlyPriceCents = money(formData, 'monthlyPriceCents');
    if (monthlyPriceCents === null) {
      throw new ValidationError('Revise os campos destacados.', [
        { field: 'monthlyPriceCents', message: 'Informe o valor: ele aparece no site.' },
      ]);
    }
    await setSitePlanPrice(key, { monthlyPriceCents });
    updateTag(SITE_OFFER_CACHE_TAG);
    revalidatePath('/dashboard', 'layout');
  });
}

export async function savePlatformPlanAction(planId: string | null, formData: FormData) {
  return changeSettings(async () =>
    savePlatformPlan(planId, {
      name: text(formData, 'name'),
      monthlyPriceCents: money(formData, 'monthlyPriceCents'),
      isActive: text(formData, 'isActive') !== 'no',
    }),
  );
}
