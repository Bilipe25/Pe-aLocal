'use server';

import { revalidatePath } from 'next/cache';
import { headers } from 'next/headers';

import { triggerNotificationsChanged } from '@/lib/pusher/server';
import type { AnnouncementInput } from '@/schemas/announcement';
import { actionError, actionSuccess, type ActionResult } from '@/server/errors';
import { sendAnnouncementTest } from '@/server/services/announcement-test.service';
import {
  cancelAnnouncement,
  saveAnnouncement,
  withdrawAnnouncement,
} from '@/server/services/platform-announcement.service';

// Cada serviço confere se quem chama é Super Admin.

const SIGNALS_AT_ONCE = 10;

/** Um sinal por loja, em partes. Sem ele, o sininho se atualiza em até um minuto. */
async function signalStores(stores: Set<string>) {
  const ids = [...stores];
  for (let index = 0; index < ids.length; index += SIGNALS_AT_ONCE) {
    await Promise.all(ids.slice(index, index + SIGNALS_AT_ONCE).map(triggerNotificationsChanged));
  }
}

async function change(run: () => Promise<Set<string> | void>): Promise<ActionResult> {
  try {
    const stores = await run();
    if (stores) await signalStores(stores);
    revalidatePath('/admin/announcements', 'layout');
    return actionSuccess(undefined);
  } catch (error) {
    return actionError(error);
  }
}

export async function saveAnnouncementAction(input: AnnouncementInput) {
  return change(async () => (await saveAnnouncement(input)).deliveredTo);
}

export async function cancelAnnouncementAction(id: string) {
  return change(() => cancelAnnouncement(id));
}

export async function withdrawAnnouncementAction(id: string) {
  return change(() => withdrawAnnouncement(id));
}

export async function sendAnnouncementTestAction(input: {
  title: string;
  message: string;
  subscription: PushSubscriptionJSON;
}): Promise<ActionResult> {
  try {
    const host = (await headers()).get('host');
    await sendAnnouncementTest(input, `https://${host}`);
    return actionSuccess(undefined);
  } catch (error) {
    return actionError(error);
  }
}
