'use client';

import { useEffect, useState } from 'react';

/**
 * Conta para baixo a partir do que o servidor disse que faltava. Mede só o tempo
 * que passou desde a resposta: a hora do celular pode estar errada.
 */
export function useRemainingSeconds(remainingSeconds: number | null, receivedAt: number) {
  const [now, setNow] = useState(() => performance.now());
  const running = remainingSeconds !== null && remainingSeconds > 0;
  useEffect(() => {
    if (!running) return;
    const tick = () => setNow(performance.now());
    const timer = window.setInterval(tick, 1_000);
    return () => window.clearInterval(timer);
  }, [receivedAt, running]);
  if (remainingSeconds === null) return null;
  return Math.max(0, remainingSeconds - Math.floor(Math.max(0, now - receivedAt) / 1_000));
}

export function countdownLabel(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
