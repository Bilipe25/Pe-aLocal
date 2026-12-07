'use client';

import { useEffect } from 'react';

type WakeLockSentinelLike = { release: () => Promise<void>; released?: boolean };
type WakeLockApi = { request: (type: 'screen') => Promise<WakeLockSentinelLike> };

/**
 * Mantém a tela acesa enquanto a página está visível (ex.: tela da cozinha).
 * O navegador solta a trava ao trocar de aba; ela volta quando a página reaparece.
 * Sem suporte (ou sem permissão), não faz nada.
 */
export function useScreenWakeLock(enabled = true) {
  useEffect(() => {
    if (!enabled) return;
    const wakeLock = (navigator as Navigator & { wakeLock?: WakeLockApi }).wakeLock;
    if (!wakeLock) return;

    let sentinel: WakeLockSentinelLike | null = null;
    let disposed = false;

    async function acquire() {
      if (disposed || document.visibilityState !== 'visible') return;
      if (sentinel && !sentinel.released) return;
      try {
        sentinel = await wakeLock!.request('screen');
        if (disposed) void sentinel.release().catch(() => undefined);
      } catch {
        // Bateria fraca, política do navegador ou aba oculta: tenta de novo ao voltar.
        sentinel = null;
      }
    }

    const onVisibility = () => {
      if (document.visibilityState === 'visible') void acquire();
    };

    void acquire();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', onVisibility);
      void sentinel?.release().catch(() => undefined);
    };
  }, [enabled]);
}
