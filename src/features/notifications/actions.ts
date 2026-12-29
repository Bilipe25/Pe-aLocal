'use server';

import { z } from 'zod';

import { DEFAULT_PUSH_PREFERENCES, type PushPreferences } from '@/domain/notifications/push';
import { actionError, actionSuccess, NotFoundError, type ActionResult } from '@/server/errors';
import { Permission } from '@/server/permissions';
import { savePushPreference } from '@/server/services/notification-preferences.service';
import { requireActiveStoreContext } from '@/server/services/store-context.service';
import { areStoreNotificationsEnabled } from '@/server/services/store-notification.service';

const inputSchema = z.object({
  key: z.enum(
    Object.keys(DEFAULT_PUSH_PREFERENCES) as [keyof PushPreferences, ...(keyof PushPreferences)[]],
  ),
  enabled: z.boolean(),
});

/** Sempre a preferência de quem está logado. */
export async function savePushPreferenceAction(
  input: z.input<typeof inputSchema>,
): Promise<ActionResult> {
  try {
    if (!areStoreNotificationsEnabled()) throw new NotFoundError('Avisos no celular');
    const { key, enabled } = inputSchema.parse(input);
    const { session } = await requireActiveStoreContext(Permission.VIEW_STORE_OVERVIEW);
    await savePushPreference(session, key, enabled);
    return actionSuccess(undefined);
  } catch (error) {
    return actionError(error);
  }
}
