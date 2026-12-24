'use server';

import { z } from 'zod';

import { actionError, actionSuccess, AuthorizationError, ValidationError } from '@/server/errors';
import { Permission } from '@/server/permissions';
import { getKdsSnapshot } from '@/server/services/kds-query.service';
import { requireActiveStoreContext } from '@/server/services/store-context.service';

const inputSchema = z.object({ storeId: z.string().min(1).max(64) });

/** Lê a cozinha da loja que a tela mostra; recusa se a loja ativa mudou em outra aba. */
export async function getKdsSnapshotAction(input: unknown) {
  try {
    const parsed = inputSchema.safeParse(input);
    if (!parsed.success) throw new ValidationError('A loja informada é inválida.');
    const context = await requireActiveStoreContext(
      Permission.OPERATE_KITCHEN,
      parsed.data.storeId,
    );
    if (!context.store.entitlement?.kdsEnabled) {
      throw new AuthorizationError('A Tela da cozinha não está habilitada para esta loja.');
    }
    return actionSuccess(
      await getKdsSnapshot({
        tenantId: context.session.tenantId,
        storeId: context.store.id,
        estimatedTimeMaxMinutes: context.store.settings?.estimatedTimeMaxMinutes ?? 50,
      }),
    );
  } catch (error) {
    return actionError(error);
  }
}
