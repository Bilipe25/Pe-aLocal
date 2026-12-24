import 'server-only';

import { revalidatePath } from 'next/cache';

import { invalidateStorefront } from '@/features/admin/invalidate-storefront';
import { getDb } from '@/server/database/client';
import { actionError, actionSuccess, type ActionResult } from '@/server/errors';
import type { StoreScope } from '@/server/services/store-billing-transaction';

/** Faz a mudança e atualiza na hora o cardápio, o Super Admin e o painel da loja. */
export async function runStoreBillingChange(
  change: () => Promise<StoreScope>,
): Promise<ActionResult> {
  try {
    const { storeId } = await change();
    const store = await getDb().store.findUnique({
      where: { id: storeId },
      select: { id: true, slug: true },
    });
    if (store) await invalidateStorefront(store);
    revalidatePath('/admin', 'layout');
    revalidatePath('/dashboard', 'layout');
    return actionSuccess(undefined);
  } catch (error) {
    return actionError(error);
  }
}
