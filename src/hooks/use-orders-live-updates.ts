'use client';

import type Pusher from 'pusher-js';
import { useEffect } from 'react';

/** Atualiza ao voltar para a tela e de tempos em tempos enquanto há o que esperar. */
export function useRefreshWhileVisible(refresh: () => void, intervalMs: number | null) {
  useEffect(() => {
    let timer: number | undefined;
    const visible = () => document.visibilityState === 'visible' && navigator.onLine;
    const schedule = () => {
      window.clearTimeout(timer);
      if (intervalMs === null || !visible()) return;
      timer = window.setTimeout(() => {
        refresh();
        schedule();
      }, intervalMs);
    };
    const resume = () => {
      if (visible()) refresh();
      schedule();
    };
    schedule();
    window.addEventListener('online', resume);
    document.addEventListener('visibilitychange', resume);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('online', resume);
      document.removeEventListener('visibilitychange', resume);
    };
  }, [intervalMs, refresh]);
}

/** Avisa na hora quando a loja muda o pedido em destaque. Sem conexão, vale o intervalo. */
export function useOrderChannel({
  trackingToken,
  storeSlug,
  channelName,
  onChange,
}: {
  trackingToken: string | null;
  storeSlug: string;
  channelName: string | null;
  onChange: () => void;
}) {
  useEffect(() => {
    const key = process.env.NEXT_PUBLIC_PUSHER_KEY;
    const cluster = process.env.NEXT_PUBLIC_PUSHER_CLUSTER;
    if (!key || !cluster || !trackingToken || !channelName) return;
    let stopped = false;
    let client: Pusher | null = null;
    void import('pusher-js')
      .then(({ default: PusherClient }) => {
        if (stopped) return;
        client = new PusherClient(key, {
          cluster,
          channelAuthorization: {
            endpoint: `/api/orders/track/${encodeURIComponent(trackingToken)}/pusher-auth?storeSlug=${encodeURIComponent(storeSlug)}`,
            transport: 'ajax',
          },
        });
        client.subscribe(channelName).bind('tracking-updated', onChange);
      })
      .catch(() => undefined);
    return () => {
      stopped = true;
      client?.disconnect();
    };
  }, [channelName, onChange, storeSlug, trackingToken]);
}
