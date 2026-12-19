'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';

import { setProductAvailabilityAction } from '@/features/catalog/actions';
import {
  getProductAvailabilityState,
  type ProductAvailabilityState,
} from '@/domain/catalog/product-availability';
import { cn } from '@/lib/utils';

/**
 * Interruptor da lista com a legenda embaixo ("À venda" / "Esgotado").
 * Pausado não vira interruptor: tirar do cardápio é decisão maior, então o
 * toque abre a edição rápida (`onOpenPaused`).
 */
export function ProductAvailabilitySwitch({
  productId,
  productName,
  isAvailable,
  isSoldOut,
  onOpenPaused,
}: {
  productId: string;
  productName: string;
  isAvailable: boolean;
  isSoldOut: boolean;
  onOpenPaused?: () => void;
}) {
  const router = useRouter();
  const serverState = getProductAvailabilityState({ isAvailable, isSoldOut });
  // Mostra o novo estado na hora e volta atrás se o servidor recusar.
  const [optimistic, setOptimistic] = useState<{
    from: ProductAvailabilityState;
    to: ProductAvailabilityState;
  } | null>(null);
  const state = optimistic && optimistic.from === serverState ? optimistic.to : serverState;
  const pending = optimistic !== null && optimistic.from === serverState;

  // Celular: legenda embaixo do interruptor. Computador: legenda ao lado.
  const wrapper =
    'focus-visible:ring-brand-500 flex min-h-16 w-[4.75rem] shrink-0 flex-col items-center justify-center gap-1 rounded-lg bg-transparent pr-2.5 pl-0.5 focus-visible:ring-2 focus-visible:outline-none disabled:cursor-default xl:h-11 xl:min-h-0 xl:w-auto xl:flex-row xl:justify-start xl:gap-2.5 xl:px-2';

  if (state === 'paused') {
    return (
      <button
        type="button"
        onClick={onOpenPaused}
        disabled={!onOpenPaused}
        aria-label={`Pausado: ${productName}. Abrir disponibilidade`}
        className={wrapper}
      >
        <span
          className="border-text-muted! text-text-secondary flex h-[1.625rem] w-11 items-center justify-center rounded-full border-[1.5px] border-dashed"
          aria-hidden="true"
        >
          <span className="flex gap-[3px]">
            <span className="h-2.5 w-[3px] rounded-sm bg-current" />
            <span className="h-2.5 w-[3px] rounded-sm bg-current" />
          </span>
        </span>
        <span className="text-text-secondary text-xs font-semibold">Pausado</span>
      </button>
    );
  }

  const on = state === 'on-sale';

  async function toggle() {
    if (pending) return;
    const next: ProductAvailabilityState = on ? 'sold-out' : 'on-sale';
    setOptimistic({ from: serverState, to: next });
    const result = await setProductAvailabilityAction(productId, { isSoldOut: next === 'sold-out' });
    if (!result.success) {
      setOptimistic(null);
      toast.error(result.error.message);
      return;
    }
    toast.success(
      next === 'sold-out' ? `${productName} marcado como esgotado.` : `${productName} à venda de novo.`,
    );
    router.refresh();
  }

  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={`À venda: ${productName}`}
      aria-busy={pending || undefined}
      onClick={toggle}
      className={wrapper}
    >
      <span
        className={cn(
          'flex h-[1.625rem] w-11 items-center rounded-full p-[3px] transition-colors duration-150',
          on ? 'bg-[#276B43] dark:bg-[#3E9B66]' : 'bg-[#8A8176] dark:bg-[#746B60]',
        )}
        aria-hidden="true"
      >
        <span
          className={cn(
            'size-5 rounded-full bg-white shadow-[0_1px_2px_rgb(0_0_0/0.3)] transition-transform duration-150',
            on && 'translate-x-[1.125rem]',
          )}
        />
      </span>
      <span className={cn('text-xs font-semibold', on ? 'text-success' : 'text-warning')}>
        {on ? 'À venda' : 'Esgotado'}
      </span>
    </button>
  );
}
