'use client';

import { useEffect, useRef, useState } from 'react';

import type { PosOrderInput } from '@/schemas/pos';
import type { ActionResult } from '@/server/errors';

import { isPosNetworkError } from './pos-client-utils';
import {
  removePosCart,
  removePosSubmission,
  savePosSubmission,
  type PosScope,
  type PosSubmission,
} from './pos-device-store';

export type PosSubmittedOrder = {
  orderId: string;
  orderNumber: number;
  publicToken: string;
  notificationPending: boolean;
};

type Lookup =
  | { state: 'found'; order: PosSubmittedOrder }
  | { state: 'none' }
  | { state: 'unknown'; reason: 'offline' | 'session' };

/** Depois disso sem resposta, a tela passa a perguntar pelo pedido. */
const SLOW_RESPONSE_MS = 12_000;
const RETRY_MS = 4_000;
/** Dentro deste prazo a pessoa ainda espera o pedido: ele é reenviado com a mesma chave. */
const RESEND_WINDOW_MS = 2 * 60_000;
/** Um envio mais velho que isso não chega mais ao servidor. */
const LATE_ARRIVAL_MS = 60_000;

const NOT_SENT = 'O pedido não chegou a ser enviado. Confira os itens e finalize de novo.';

export async function lookupPosSubmission(scope: PosScope, key: string): Promise<Lookup> {
  try {
    const query = new URLSearchParams({ store: scope.storeId, key });
    const response = await fetch(`/api/dashboard/pos-submissions?${query}`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(8_000),
    });
    if (response.redirected || response.status === 401 || response.status === 403) {
      return { state: 'unknown', reason: 'session' };
    }
    if (!response.ok) return { state: 'unknown', reason: 'offline' };
    const body = (await response.json()) as {
      userId: string;
      order: { id: string; orderNumber: number; publicToken: string } | null;
    };
    // Outra pessoa entrou neste navegador: a resposta não vale para este envio.
    if (body.userId !== scope.userId) return { state: 'unknown', reason: 'session' };
    if (!body.order) return { state: 'none' };
    return {
      state: 'found',
      order: {
        orderId: body.order.id,
        orderNumber: body.order.orderNumber,
        publicToken: body.order.publicToken,
        notificationPending: false,
      },
    };
  } catch {
    return { state: 'unknown', reason: 'offline' };
  }
}

/**
 * Leva um envio até uma resposta certa: pedido criado ou pedido não criado.
 * Enquanto não sabe, não solta a tela.
 */
export function usePosSubmission({
  scope,
  send,
  onSent,
  onReleased,
}: {
  scope: PosScope;
  send: (input: PosOrderInput) => Promise<ActionResult<PosSubmittedOrder>>;
  onSent: (submission: PosSubmission, order: PosSubmittedOrder) => void;
  /** O pedido com certeza não existe: a edição pode voltar. */
  onReleased: (submission: PosSubmission, message: string) => void;
}) {
  const [phase, setPhase] = useState<'idle' | 'sending' | 'checking'>('idle');
  const [reason, setReason] = useState<'offline' | 'session'>('offline');
  const runRef = useRef(0);
  const busyRef = useRef(false);
  const wakeRef = useRef<() => void>(() => undefined);
  const handlersRef = useRef({ onSent, onReleased });
  useEffect(() => {
    handlersRef.current = { onSent, onReleased };
  });

  useEffect(() => {
    const wake = () => wakeRef.current();
    window.addEventListener('online', wake);
    return () => {
      window.removeEventListener('online', wake);
      // Saiu da tela no meio: o registro fica no aparelho e é conferido na volta.
      runRef.current += 1;
      busyRef.current = false;
    };
  }, []);

  function pause(ms: number, until?: Promise<unknown>) {
    return new Promise<void>((resolve) => {
      const timer = window.setTimeout(resolve, ms);
      wakeRef.current = () => {
        window.clearTimeout(timer);
        resolve();
      };
      void until?.then(wakeRef.current);
    });
  }

  async function run(initial: PosSubmission, startBySending: boolean) {
    if (busyRef.current) return;
    busyRef.current = true;
    const token = ++runRef.current;
    const current = () => token === runRef.current;
    let submission = initial;
    let sendNow = startBySending;
    let refusal: string | null = null;
    // Última tentativa que pode ainda estar a caminho do servidor.
    let uncertainAt = startBySending ? 0 : initial.lastAt;

    const sent = (order: PosSubmittedOrder) => {
      removePosCart(scope, submission.tabId);
      removePosSubmission(scope, submission.key);
      busyRef.current = false;
      setPhase('idle');
      handlersRef.current.onSent(submission, order);
    };
    const release = (message: string) => {
      removePosSubmission(scope, submission.key);
      busyRef.current = false;
      setPhase('idle');
      handlersRef.current.onReleased(submission, message);
    };

    setPhase(startBySending ? 'sending' : 'checking');
    while (current()) {
      if (sendNow && submission.content) {
        sendNow = false;
        submission = { ...submission, lastAt: Date.now() };
        savePosSubmission(scope, submission);
        let result: ActionResult<PosSubmittedOrder> | undefined;
        const attempt = send(submission.content!.input).then((value) => {
          result = value;
        });
        await pause(SLOW_RESPONSE_MS, attempt);
        // Resposta demorada: pergunta pelo pedido, sem reenviar por cima do que está no ar.
        while (current() && !result) {
          setPhase('checking');
          const lookup = await lookupPosSubmission(scope, submission.key);
          if (!current()) return;
          if (lookup.state === 'found') return sent(lookup.order);
          setReason(lookup.state === 'unknown' ? lookup.reason : 'offline');
          if (!result) await pause(RETRY_MS, attempt);
        }
        if (!current() || !result) return;
        if (result.success) return sent(result.data);
        if (isPosNetworkError(result)) {
          uncertainAt = submission.lastAt;
          setPhase('checking');
        } else {
          // Um erro pode vir depois de o pedido ter sido gravado: confere antes de soltar.
          refusal = result.error.message;
        }
      }

      const lookup = await lookupPosSubmission(scope, submission.key);
      if (!current()) return;
      if (lookup.state === 'found') return sent(lookup.order);
      if (lookup.state === 'none') {
        const now = Date.now();
        if (refusal) {
          if (now - uncertainAt > LATE_ARRIVAL_MS) return release(refusal);
        } else if (submission.content && now - submission.firstAt < RESEND_WINDOW_MS) {
          sendNow = true;
          await pause(1_000);
          continue;
        } else if (now - submission.lastAt > LATE_ARRIVAL_MS) return release(NOT_SENT);
      } else {
        setReason(lookup.reason);
      }
      setPhase('checking');
      await pause(RETRY_MS);
    }
  }

  return {
    phase,
    reason,
    /** Envia um pedido novo. */
    submit: (submission: PosSubmission) => run(submission, true),
    /** Descobre o que aconteceu com um envio que ficou sem resposta. */
    resume: (submission: PosSubmission) => run(submission, false),
    checkNow: () => wakeRef.current(),
  };
}
