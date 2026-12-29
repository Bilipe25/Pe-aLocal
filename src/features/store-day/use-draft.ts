'use client';

import { useCallback, useEffect, useState } from 'react';

/** O que foi digitado sobrevive a uma queda de internet ou a uma recarga. */
export function useDraft<T extends Record<string, string>>(key: string, empty: T) {
  const [draft, setDraft] = useState(empty);

  useEffect(() => {
    // Só depois da hidratação: o servidor não conhece o que está neste aparelho.
    const timer = window.setTimeout(() => {
      try {
        const saved = window.localStorage.getItem(key);
        if (saved) setDraft((current) => ({ ...current, ...(JSON.parse(saved) as Partial<T>) }));
      } catch {
        // Sem armazenamento no aparelho, a tela funciona sem rascunho.
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [key]);

  const update = useCallback(
    (change: Partial<T>) =>
      setDraft((current) => {
        const next = { ...current, ...change };
        try {
          window.localStorage.setItem(key, JSON.stringify(next));
        } catch {
          // Idem.
        }
        return next;
      }),
    [key],
  );
  const clear = useCallback(() => {
    try {
      window.localStorage.removeItem(key);
    } catch {
      // Idem.
    }
  }, [key]);
  return { draft, update, clear };
}
