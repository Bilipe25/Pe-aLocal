'use server';

import type { TenantStatus } from '@prisma/client';
import { revalidatePath } from 'next/cache';

import { actionError, actionSuccess, type ActionResult } from '@/server/errors';
import { changeTenantStatus } from '@/server/services/admin.service';
import {
  addTenantMember,
  createStoreForTenant,
  createTenantWithOwner,
} from '@/server/services/tenant.service';

export async function changeTenantStatusAction(
  tenantId: string,
  nextStatus: Extract<TenantStatus, 'ACTIVE' | 'SUSPENDED'>,
): Promise<void> {
  await changeTenantStatus(tenantId, nextStatus);
  revalidatePath('/admin');
  revalidatePath('/admin/tenants');
  revalidatePath(`/admin/tenants/${tenantId}`);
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
    });
    revalidatePath('/admin');
    revalidatePath('/admin/tenants');
    return actionSuccess({ tenantId: result.tenantId });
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
    });
    revalidatePath('/admin/tenants');
    revalidatePath(`/admin/tenants/${tenantId}`);
    return actionSuccess(result);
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
