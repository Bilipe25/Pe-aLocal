'use server';

import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';

import { CUSTOMER_SEARCH_COOKIE } from '@/features/customers/search-cookie';

import type { CustomerReturnCampaignInput } from '@/schemas/customer-relationship';
import { actionError, actionSuccess, type ActionResult } from '@/server/errors';
import { createCustomerReturnCampaign } from '@/server/services/customer-return-campaign.service';
import {
  anonymizeCustomer,
  findCustomerMergeCandidates,
  mergeCustomers,
  setCustomerBlocked,
  unlinkCustomerConsumerIdentity,
  updateCustomerContact,
  updateCustomerNotes,
} from '@/server/services/customers-v1.service';
import { z } from 'zod';
import { ValidationError } from '@/server/errors';

export async function createCustomerReturnCampaignAction(
  input: CustomerReturnCampaignInput,
): Promise<ActionResult<{ campaignId: string; recipients: number }>> {
  try {
    const result = await createCustomerReturnCampaign(input);
    revalidatePath('/dashboard/customers');
    revalidatePath('/dashboard/customers/return');
    return actionSuccess({ campaignId: result.campaignId, recipients: result.recipients });
  } catch (error) {
    return actionError(error);
  }
}

export async function unlinkCustomerAccountAction(customerId: string): Promise<ActionResult<void>> {
  try {
    if (!z.guid().safeParse(customerId).success) throw new ValidationError();
    await unlinkCustomerConsumerIdentity(customerId);
    revalidatePath(`/dashboard/customers/${customerId}`);
    return actionSuccess(undefined);
  } catch (error) {
    return actionError(error);
  }
}

export async function anonymizeCustomerAction(customerId: string): Promise<ActionResult<void>> {
  try {
    if (!z.guid().safeParse(customerId).success) throw new ValidationError();
    await anonymizeCustomer(customerId);
    revalidatePath('/dashboard/customers');
    revalidatePath(`/dashboard/customers/${customerId}`);
    return actionSuccess(undefined);
  } catch (error) {
    return actionError(error);
  }
}


/**
 * A busca vai num cookie de curta duração em vez da URL, para o telefone
 * pesquisado não ficar no histórico do navegador nem em logs.
 */
export async function searchCustomersAction(formData: FormData) {
  const search = String(formData.get('search') ?? '').trim().slice(0, 80);
  const params = new URLSearchParams();
  const segment = String(formData.get('segment') ?? '');
  const sort = String(formData.get('sort') ?? '');
  if (/^[A-Z]{1,20}$/u.test(segment) && segment !== 'ALL') params.set('segment', segment);
  if (/^[A-Z]{1,20}$/u.test(sort) && sort !== 'RECENT') params.set('sort', sort);
  // Filtros (sem dado pessoal) continuam na URL para poder compartilhar a visão.
  for (const key of ['periodo', 'bairro', 'pagamento', 'ticket', 'produto']) {
    const value = String(formData.get(key) ?? '').trim().slice(0, 80);
    if (value) params.set(key, value);
  }
  const store = await cookies();
  if (search) {
    store.set(CUSTOMER_SEARCH_COOKIE, search, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/dashboard/customers',
      maxAge: 15 * 60,
    });
    params.set('busca', '1');
  } else {
    store.delete({ name: CUSTOMER_SEARCH_COOKIE, path: '/dashboard/customers' });
  }
  const query = params.toString();
  redirect(`/dashboard/customers${query ? `?${query}` : ''}`);
}

const customerIdSchema = z.guid();

function revalidateCustomer(customerId: string) {
  revalidatePath('/dashboard/customers');
  revalidatePath(`/dashboard/customers/${customerId}`);
}

export async function updateCustomerNotesAction(
  customerId: string,
  input: { note: string; tags: string[] },
): Promise<ActionResult<void>> {
  try {
    const parsed = z
      .object({ note: z.string().max(500), tags: z.array(z.string().max(40)).max(20) })
      .safeParse(input);
    if (!customerIdSchema.safeParse(customerId).success || !parsed.success) {
      throw new ValidationError('Revise a anotação e os marcadores.');
    }
    await updateCustomerNotes(customerId, parsed.data);
    revalidateCustomer(customerId);
    return actionSuccess(undefined);
  } catch (error) {
    return actionError(error);
  }
}

export async function setCustomerBlockedAction(
  customerId: string,
  input: { blocked: boolean; reason?: string },
): Promise<ActionResult<void>> {
  try {
    const parsed = z
      .object({ blocked: z.boolean(), reason: z.string().max(200).optional() })
      .safeParse(input);
    if (!customerIdSchema.safeParse(customerId).success || !parsed.success) {
      throw new ValidationError();
    }
    await setCustomerBlocked(customerId, parsed.data);
    revalidateCustomer(customerId);
    return actionSuccess(undefined);
  } catch (error) {
    return actionError(error);
  }
}

export async function updateCustomerContactAction(
  customerId: string,
  input: { name: string; phone: string },
): Promise<ActionResult<void>> {
  try {
    const parsed = z.object({ name: z.string().max(120), phone: z.string().max(30) }).safeParse(input);
    if (!customerIdSchema.safeParse(customerId).success || !parsed.success) {
      throw new ValidationError();
    }
    await updateCustomerContact(customerId, parsed.data);
    revalidateCustomer(customerId);
    return actionSuccess(undefined);
  } catch (error) {
    return actionError(error);
  }
}

export async function findCustomerMergeCandidatesAction(
  customerId: string,
  search = '',
): Promise<ActionResult<Awaited<ReturnType<typeof findCustomerMergeCandidates>>>> {
  try {
    if (!customerIdSchema.safeParse(customerId).success) throw new ValidationError();
    return actionSuccess(await findCustomerMergeCandidates(customerId, String(search).slice(0, 80)));
  } catch (error) {
    return actionError(error);
  }
}

export async function mergeCustomersAction(
  targetId: string,
  sourceId: string,
): Promise<ActionResult<void>> {
  try {
    if (!customerIdSchema.safeParse(targetId).success || !customerIdSchema.safeParse(sourceId).success) {
      throw new ValidationError();
    }
    await mergeCustomers(targetId, sourceId);
    revalidateCustomer(targetId);
    return actionSuccess(undefined);
  } catch (error) {
    return actionError(error);
  }
}
