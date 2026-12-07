'use client';

import { useEffect, useState } from 'react';

import { getNewOrderBadgeCountAction } from '@/features/orders/query-actions';

const POLL_INTERVAL_MS = 60_000;

/**
 * Quantos pedidos aguardam aceite agora, para o contador da barra inferior.
 * Atualiza ao trocar de página, ao voltar para a aba e a cada minuto com a aba
 * visível. Em falha, mantém o último valor conhecido.
 */
export function useNewOrderBadge(enabled: boolean, pathname: string) {
  const [count, setCount] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;

    async function refresh() {
      if (document.visibilityState === 'hidden') return;
      try {
        const result = await getNewOrderBadgeCountAction();
        if (!cancelled && result.success) setCount(result.data);
      } catch {
        // Contador é auxiliar: a Central de pedidos continua sendo a fonte da fila.
      }
    }

    void refresh();
    const interval = window.setInterval(() => void refresh(), POLL_INTERVAL_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [enabled, pathname]);

  return enabled ? count : 0;
}
