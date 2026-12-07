'use client';

import { useEffect, useMemo, useRef, useState } from 'react';

import {
  evaluateEffectiveStoreAvailability,
  type EffectiveStoreAvailability,
  type PublicStoreAvailabilityInput,
} from '@/features/stores/availability';

/** Snapshot servido no HTML estático é confirmado no servidor depois desta idade. */
export const AVAILABILITY_SNAPSHOT_MAX_AGE_MS = 30_000;
/** Intervalo mínimo entre confirmações ao voltar para a aba. */
const AVAILABILITY_REFRESH_INTERVAL_MS = 30_000;
/** setTimeout aceita no máximo ~24,8 dias; reavaliamos antes disso. */
const MAX_TIMER_DELAY_MS = 6 * 60 * 60 * 1_000;

interface AvailabilityResponse {
  input: PublicStoreAvailabilityInput;
  generatedAt: number;
}

function isAvailabilityResponse(value: unknown): value is AvailabilityResponse {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<AvailabilityResponse>;
  return (
    typeof candidate.generatedAt === 'number' &&
    Boolean(candidate.input) &&
    typeof candidate.input === 'object' &&
    Array.isArray(candidate.input.openingHours) &&
    Array.isArray(candidate.input.scheduleExceptions)
  );
}

/**
 * Avalia a disponibilidade da loja no navegador a partir das entradas
 * cacheadas na página estática. Retorna `null` no servidor e durante a
 * hidratação, para que nenhuma marcação congelada no build afirme "aberta" ou
 * "fechada"; os componentes mostram um estado neutro até lá.
 *
 * Mantém o estado correto sem recarregar: reavalia no próximo horário de
 * abertura/fechamento e confirma no servidor quando o snapshot está velho ou a
 * aba volta ao primeiro plano (fechamento manual e pausa aparecem em segundos).
 */
export function useStoreAvailability(options: {
  storeSlug: string;
  input: PublicStoreAvailabilityInput;
  generatedAt: number;
}): EffectiveStoreAvailability | null {
  const { storeSlug, input, generatedAt } = options;
  const [fetched, setFetched] = useState<AvailabilityResponse | null>(null);
  const [availability, setAvailability] = useState<EffectiveStoreAvailability | null>(null);
  const lastCheckRef = useRef(0);

  // Compara a entrada pelo conteúdo (já serializável): um objeto novo com os
  // mesmos dados a cada renderização não pode reiniciar a avaliação, senão o
  // setAvailability abaixo entra em laço infinito de renderização.
  const inputKey = JSON.stringify(input);

  // Vale a entrada mais recente: a da página (nova renderização do servidor) ou
  // a confirmada pela rota sem cache.
  const source = useMemo(
    () =>
      fetched && fetched.generatedAt > generatedAt
        ? fetched
        : { input: JSON.parse(inputKey) as PublicStoreAvailabilityInput, generatedAt },
    [fetched, inputKey, generatedAt],
  );

  // Avalia com o relógio atual e agenda a próxima transição de horário.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const evaluate = () => {
      const next = evaluateEffectiveStoreAvailability(source.input, new Date());
      setAvailability(next);
      if (next.nextTransitionAt) {
        const delay = new Date(next.nextTransitionAt).getTime() - Date.now() + 1_000;
        timer = setTimeout(evaluate, Math.min(Math.max(delay, 1_000), MAX_TIMER_DELAY_MS));
      }
    };
    evaluate();
    return () => {
      if (timer) clearTimeout(timer);
    };
  }, [source]);

  // Confirma no servidor (sem cache) quando o HTML é antigo e ao voltar para a aba.
  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();

    async function refresh() {
      lastCheckRef.current = Date.now();
      try {
        const response = await fetch(
          `/api/storefront/${encodeURIComponent(storeSlug)}/availability`,
          { cache: 'no-store', signal: controller.signal },
        );
        if (!response.ok) return;
        const payload: unknown = await response.json();
        if (cancelled || !isAvailabilityResponse(payload)) return;
        setFetched((current) =>
          current && current.generatedAt >= payload.generatedAt ? current : payload,
        );
      } catch {
        // Mantém a avaliação local; o checkout confirma no servidor de qualquer forma.
      }
    }

    if (Date.now() - generatedAt > AVAILABILITY_SNAPSHOT_MAX_AGE_MS) void refresh();

    function onVisibilityChange() {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastCheckRef.current < AVAILABILITY_REFRESH_INTERVAL_MS) return;
      void refresh();
    }
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      cancelled = true;
      controller.abort();
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [storeSlug, generatedAt]);

  return availability;
}
