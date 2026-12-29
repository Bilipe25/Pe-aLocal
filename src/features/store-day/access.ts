import 'server-only';

import { notFound, redirect } from 'next/navigation';

import { AuthorizationError, NotFoundError, TenantAccessError } from '@/server/errors';
import { hasTenantPermission, Permission } from '@/server/permissions';
import { requireActiveStoreContext } from '@/server/services/store-context.service';
import { isDayClosingEnabled } from '@/server/services/store-day.service';

/** Dono ou gerente, em loja com a chave ligada. Os demais voltam ao Início. */
export async function requireClosingPage() {
  let context;
  try {
    context = await requireActiveStoreContext(Permission.CLOSE_STORE_DAY);
  } catch (error) {
    if (error instanceof TenantAccessError) redirect('/dashboard/stores');
    if (error instanceof AuthorizationError) redirect('/dashboard');
    throw error;
  }
  const { session, store } = context;
  const scope = { tenantId: session.tenantId, storeId: store.id };
  if (!(await isDayClosingEnabled(scope))) redirect('/dashboard');
  const seesSales = hasTenantPermission(session, Permission.VIEW_BASIC_REPORTS);
  return { scope, session, store, seesSales };
}

export const validDate = (value: unknown) =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : undefined;

export async function orNotFound<T>(operation: Promise<T>): Promise<T> {
  try {
    return await operation;
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }
}
