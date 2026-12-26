'use client';

import type { Channel } from 'pusher-js';

import { privateStoreChannel } from '@/lib/pusher/channels';
import { getPusherClient } from '@/lib/pusher/client';

const holders = new Map<string, number>();

/**
 * O canal da loja tem mais de um ouvinte na mesma aba (a tela e o sininho). O
 * Pusher encerra o canal no primeiro `unsubscribe`, então só o último a sair encerra.
 */
export function subscribeStoreChannel(storeId: string): { channel: Channel; release: () => void } {
  const client = getPusherClient();
  const name = privateStoreChannel(storeId);
  const channel = client.subscribe(name);
  holders.set(name, (holders.get(name) ?? 0) + 1);
  let released = false;
  return {
    channel,
    release: () => {
      if (released) return;
      released = true;
      const remaining = (holders.get(name) ?? 1) - 1;
      if (remaining > 0) {
        holders.set(name, remaining);
        return;
      }
      holders.delete(name);
      client.unsubscribe(name);
    },
  };
}
