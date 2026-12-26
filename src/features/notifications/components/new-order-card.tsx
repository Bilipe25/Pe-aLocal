'use client';

import { ShoppingBag, X } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { useEffect, useEffectEvent, useState } from 'react';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

import { newOrderText } from '../presentation';
import type { NewOrderHighlight } from '../types';

const VISIBLE_MS = 6_000;

/** Aviso que desce do topo. Não tira o foco e espera quem está com o dedo ou o mouse nele. */
export function NewOrderCard({
  orders,
  onDismiss,
  onView,
}: {
  orders: NewOrderHighlight[];
  onDismiss: () => void;
  onView: () => void;
}) {
  const pathname = usePathname();
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const held = hovered || focused;
  const dismiss = useEffectEvent(onDismiss);
  const text = newOrderText(orders);

  useEffect(() => {
    if (held) return;
    let timeout: number | undefined;
    const schedule = () => {
      window.clearTimeout(timeout);
      // Com a aba escondida ninguém viu ainda: a contagem recomeça na volta.
      if (document.visibilityState === 'visible') {
        timeout = window.setTimeout(() => dismiss(), VISIBLE_MS);
      }
    };
    schedule();
    document.addEventListener('visibilitychange', schedule);
    return () => {
      window.clearTimeout(timeout);
      document.removeEventListener('visibilitychange', schedule);
    };
  }, [held, orders.length]);

  if (!text) return null;
  return (
    <div
      role="group"
      aria-label={text.title}
      className={cn(
        'new-order-card bg-surface text-text-primary shadow-overlay fixed z-[45] flex items-center gap-3 rounded-xl p-3',
        pathname.startsWith('/dashboard/pos') && 'new-order-card-pos',
      )}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onPointerCancel={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
    >
      <span className="bg-brand-500 grid size-10 shrink-0 place-items-center rounded-full text-white max-[359px]:hidden">
        <ShoppingBag className="size-5" aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block leading-tight font-bold">{text.title}</span>
        {text.detail ? (
          <span className="text-text-secondary mt-0.5 block text-sm leading-tight">
            {text.detail}
          </span>
        ) : null}
      </span>
      <Button type="button" size="sm" className="h-11 shrink-0 px-4" onClick={onView}>
        Ver
      </Button>
      <button
        type="button"
        aria-label="Fechar aviso de pedido novo"
        onClick={onDismiss}
        className="text-text-secondary focus-visible:ring-brand-500 -mr-1 grid h-11 w-8 shrink-0 place-items-center rounded-lg focus-visible:ring-2 focus-visible:outline-none"
      >
        <X className="size-4" aria-hidden="true" />
      </button>
    </div>
  );
}
