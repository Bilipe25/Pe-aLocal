'use client';

import { useEffect, useEffectEvent, useRef } from 'react';

import type { KdsCancelledOrderDTO, KdsOrderDTO, KdsSnapshotDTO } from '@/types/kds';

/** Intervalo entre os avisos de um pedido que ninguém viu ainda. */
export const KDS_ALERT_REPEAT_MS = 20_000;

/**
 * Avisa pedido novo e cancelamento, e repete o som até alguém tocar na tela, iniciar o
 * pedido ou ele sair da fila. O que já estava na tela ao abrir não toca.
 */
export function useKdsAlerts({
  snapshot,
  play,
  onArrived,
  onCancelled,
}: {
  snapshot: KdsSnapshotDTO;
  play: () => void;
  onArrived: (orders: KdsOrderDTO[]) => void;
  onCancelled: (order: KdsCancelledOrderDTO) => void;
}) {
  const previousRef = useRef<{
    todo: Set<string>;
    known: Set<string>;
    cancelled: Set<string>;
  } | null>(null);
  const waitingRef = useRef(new Set<string>());
  const playSound = useEffectEvent(play);
  const notifyArrived = useEffectEvent(onArrived);
  const notifyCancelled = useEffectEvent(onCancelled);

  useEffect(() => {
    const todo = new Set(snapshot.lanes.TODO.items.map((order) => order.id));
    const cancelled = new Set(snapshot.cancelled.map((order) => order.id));
    const previous = previousRef.current;
    const known = new Set(
      Object.values(snapshot.lanes).flatMap((lane) => lane.items.map((order) => order.id)),
    );
    previousRef.current = { todo, known, cancelled };
    if (!previous) return;

    const waiting = waitingRef.current;
    for (const id of waiting) if (!todo.has(id) && !cancelled.has(id)) waiting.delete(id);
    const arrived = [...todo].filter((id) => !previous.todo.has(id));
    if (arrived.length > 0) {
      notifyArrived(snapshot.lanes.TODO.items.filter((order) => arrived.includes(order.id)));
    }
    const newlyCancelled = snapshot.cancelled.filter((order) => !previous.cancelled.has(order.id));
    // Pedido que voltou de etapa toca uma vez, mas não insiste: a cozinha já o conhece.
    for (const id of arrived) if (!previous.known.has(id)) waiting.add(id);
    for (const order of newlyCancelled) {
      waiting.add(order.id);
      notifyCancelled(order);
    }
    if (arrived.length > 0 || newlyCancelled.length > 0) playSound();
  }, [snapshot]);

  useEffect(() => {
    const seen = () => waitingRef.current.clear();
    const timer = window.setInterval(() => {
      if (waitingRef.current.size > 0) playSound();
    }, KDS_ALERT_REPEAT_MS);
    window.addEventListener('pointerdown', seen);
    window.addEventListener('keydown', seen);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('pointerdown', seen);
      window.removeEventListener('keydown', seen);
    };
  }, []);
}
