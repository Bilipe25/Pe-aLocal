'use server';

import type { TenantStatus } from '@prisma/client';
import { revalidatePath, updateTag } from 'next/cache';
import { headers } from 'next/headers';

import { CACHE_TAGS } from '@/server/cache';
import { getDb } from '@/server/database/client';
import { listStoreAssetIds } from '@/server/repositories/store-asset.repository';
import { actionError, actionSuccess, type ActionResult } from '@/server/errors';
import { changeTenantStatus } from '@/server/services/admin.service';
import {
  addTenantMember,
  createStoreForTenant,
  createTenantWithOwner,
  sendTenantMemberPasswordReset,
  setStoreActiveForTenant,
  updateTenantMemberAccess,
  updateTenantProfile,
} from '@/server/services/tenant.service';
import { recordStoreSubscriptionPayment } from '@/server/services/store-subscription.service';
import { resolvePaymentAlertAsAdmin } from '@/server/services/payment-provider-alert-query.service';

/**
 * O cardápio, a disponibilidade e as imagens públicas são cacheados; a mudança
 * de status precisa valer na hora. Sem limpar as imagens, a resposta "não
 * encontrada" guardada enquanto a loja estava fora deixaria as fotos quebradas
 * por alguns minutos depois de reativar.
 */
async function invalidateStorefront(store: { id: string; slug: string }) {
  updateTag(CACHE_TAGS.store(store.id));
  updateTag(CACHE_TAGS.storeSlug(store.slug));
  updateTag(CACHE_TAGS.capabilities(store.id));
  const assetIds = await listStoreAssetIds(store.id);
  assetIds.forEach((assetId) => updateTag(CACHE_TAGS.asset(assetId)));
}

async function getDbStoreRef(tenantId: string, storeId: string) {
  return getDb().store.findFirst({
    where: { id: storeId, tenantId },
    select: { id: true, slug: true },
  });
}

function revalidateTenantPages(tenantId: string) {
  revalidatePath('/admin');
  revalidatePath('/admin/tenants');
  revalidatePath(`/admin/tenants/${tenantId}`);
}

export async function changeTenantStatusAction(
  tenantId: string,
  nextStatus: Extract<TenantStatus, 'ACTIVE' | 'SUSPENDED'>,
): Promise<ActionResult> {
  try {
    const tenant = await changeTenantStatus(tenantId, nextStatus);
    await Promise.all(tenant.stores.map(invalidateStorefront));
    revalidateTenantPages(tenantId);
    return actionSuccess(undefined);
  } catch (error) {
    return actionError(error);
  }
}

function text(formData: FormData, name: string) {
  const value = formData.get(name);
  return typeof value === 'string' ? value : undefined;
}

export async function createTenantAction(
  formData: FormData,
): Promise<ActionResult<{ tenantId: string }>> {
  try {
    const result = await createTenantWithOwner({
      tenantName: text(formData, 'tenantName'),
      document: text(formData, 'document'),
      ownerName: text(formData, 'ownerName'),
      ownerEmail: text(formData, 'ownerEmail'),
      ownerPassword: text(formData, 'ownerPassword'),
      storeName: text(formData, 'storeName'),
      storeSlug: text(formData, 'storeSlug'),
      storePlan: text(formData, 'storePlan') || undefined,
    });
    revalidatePath('/admin');
    revalidatePath('/admin/tenants');
    return actionSuccess({ tenantId: result.tenantId });
  } catch (error) {
    return actionError(error);
  }
}

export async function updateTenantProfileAction(
  tenantId: string,
  formData: FormData,
): Promise<ActionResult> {
  try {
    await updateTenantProfile(tenantId, {
      name: text(formData, 'name'),
      document: text(formData, 'document'),
    });
    revalidateTenantPages(tenantId);
    return actionSuccess(undefined);
  } catch (error) {
    return actionError(error);
  }
}

export async function createStoreAction(
  tenantId: string,
  formData: FormData,
): Promise<ActionResult<{ storeId: string }>> {
  try {
    const result = await createStoreForTenant(tenantId, {
      name: text(formData, 'name'),
      slug: text(formData, 'slug'),
      plan: text(formData, 'plan') || undefined,
    });
    revalidatePath('/admin/tenants');
    revalidatePath(`/admin/tenants/${tenantId}`);
    return actionSuccess(result);
  } catch (error) {
    return actionError(error);
  }
}

export async function setStoreActiveAction(
  tenantId: string,
  storeId: string,
  isActive: boolean,
): Promise<ActionResult> {
  try {
    const store = await setStoreActiveForTenant(tenantId, storeId, isActive);
    await invalidateStorefront(store);
    revalidateTenantPages(tenantId);
    revalidatePath(`/dashboard/stores/${storeId}`);
    return actionSuccess(undefined);
  } catch (error) {
    return actionError(error);
  }
}

export async function recordStorePaymentAction(
  tenantId: string,
  storeId: string,
  formData: FormData,
): Promise<ActionResult<{ paidThrough: string }>> {
  try {
    const result = await recordStoreSubscriptionPayment(tenantId, storeId, {
      months: formData.get('months'),
      planKey: formData.get('planKey') || undefined,
    });
    const store = await getDbStoreRef(tenantId, storeId);
    if (store) await invalidateStorefront(store);
    revalidateTenantPages(tenantId);
    revalidatePath('/dashboard', 'layout');
    return actionSuccess({ paidThrough: result.paidThrough.toISOString() });
  } catch (error) {
    return actionError(error);
  }
}

export async function addTenantMemberAction(
  tenantId: string,
  formData: FormData,
): Promise<ActionResult<{ createdAccount: boolean }>> {
  try {
    const result = await addTenantMember(tenantId, {
      name: text(formData, 'name'),
      email: text(formData, 'email'),
      role: text(formData, 'role'),
      password: text(formData, 'password'),
    });
    revalidatePath('/admin/tenants');
    revalidatePath(`/admin/tenants/${tenantId}`);
    return actionSuccess({ createdAccount: result.createdAccount });
  } catch (error) {
    return actionError(error);
  }
}

export async function updateTenantMemberAccessAction(
  tenantId: string,
  memberId: string,
  input: { role?: string; isActive?: boolean },
): Promise<ActionResult> {
  try {
    await updateTenantMemberAccess(tenantId, memberId, input);
    revalidatePath(`/admin/tenants/${tenantId}`);
    return actionSuccess(undefined);
  } catch (error) {
    return actionError(error);
  }
}

async function resolveAppUrl() {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, '');
  const requestHeaders = await headers();
  const host = requestHeaders.get('x-forwarded-host') ?? requestHeaders.get('host');
  const protocol =
    requestHeaders.get('x-forwarded-proto') ??
    (process.env.NODE_ENV === 'development' ? 'http' : 'https');
  return `${protocol}://${host}`;
}

export async function sendTenantMemberPasswordResetAction(
  tenantId: string,
  memberId: string,
): Promise<ActionResult<{ email: string }>> {
  try {
    const result = await sendTenantMemberPasswordReset(tenantId, memberId, await resolveAppUrl());
    return actionSuccess(result);
  } catch (error) {
    return actionError(error);
  }
}

export async function resolvePaymentAlertAsAdminAction(alertId: string) {
  try {
    const result = await resolvePaymentAlertAsAdmin(alertId);
    revalidatePath('/admin');
    return actionSuccess(result);
  } catch (error) {
    return actionError(error);
  }
}
