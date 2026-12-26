import { NOTIFICATIONS_CHANGED_EVENT, privateStoreChannel } from '@/lib/pusher/channels';
import { createPusherHttpClient, type PusherHttpClientConfig } from '@/lib/pusher/http-client';

/** Para a tarefa agendada, que não tem as credenciais no ambiente do Next. */
export function createNotificationsSignal(config: PusherHttpClientConfig) {
  const client = createPusherHttpClient(config);
  return async (storeId: string) => {
    try {
      await client.trigger(privateStoreChannel(storeId), NOTIFICATIONS_CHANGED_EVENT, {
        schemaVersion: 1,
        timestamp: Date.now(),
      });
    } catch (error) {
      console.error('[NOTIFICATIONS_SIGNAL_FAILED]', {
        storeId,
        message: error instanceof Error ? error.message : 'unknown',
      });
    }
  };
}
