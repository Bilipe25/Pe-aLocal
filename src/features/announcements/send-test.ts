import { isPushSupported, subscribeDevice } from '@/lib/web-push/device';

import { sendAnnouncementTestAction } from './actions';

/** Pede a permissão (só depois do toque) e manda a prévia para este aparelho. */
export async function sendTestToThisDevice(
  publicVapidKey: string,
  text: { title: string; message: string },
): Promise<{ ok: boolean; message: string }> {
  if (!isPushSupported()) {
    return {
      ok: false,
      message: 'Este navegador não recebe avisos. No iPhone, instale o painel na tela de início.',
    };
  }
  if ((await Notification.requestPermission()) !== 'granted') {
    return {
      ok: false,
      message: 'Libere as notificações deste site no navegador e tente de novo.',
    };
  }
  try {
    const subscription = await subscribeDevice(publicVapidKey);
    const result = await sendAnnouncementTestAction({
      ...text,
      subscription: subscription.toJSON(),
    });
    return result.success
      ? { ok: true, message: 'Teste enviado para este aparelho.' }
      : { ok: false, message: result.error.message };
  } catch {
    return { ok: false, message: 'Não foi possível enviar o teste. Tente de novo.' };
  }
}
