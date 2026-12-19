'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';

import { setOptionAvailabilityAction } from '@/features/catalog/catalog-tools-actions';
import { cn } from '@/lib/utils';

/**
 * Interruptor da opção com a legenda embaixo ("Disponível" / "Pausado").
 * Vale na hora, sem abrir o formulário da opção.
 */
export function OptionAvailabilityToggle({
  optionId,
  optionName,
  isAvailable,
}: {
  optionId: string;
  optionName: string;
  isAvailable: boolean;
}) {
  const router = useRouter();
  // Mostra o novo estado na hora e volta atrás se o servidor recusar.
  const [optimistic, setOptimistic] = useState<{ from: boolean; to: boolean } | null>(null);
  const available = optimistic && optimistic.from === isAvailable ? optimistic.to : isAvailable;
  const pending = optimistic !== null && optimistic.from === isAvailable;

  async function toggle() {
    if (pending) return;
    const next = !available;
    setOptimistic({ from: isAvailable, to: next });
    const result = await setOptionAvailabilityAction(optionId, next);
    if (!result.success) {
      setOptimistic(null);
      toast.error(result.error.message);
      return;
    }
    toast.success(next ? `${optionName} disponível.` : `${optionName} pausado.`);
    router.refresh();
  }

  return (
    <button
      type="button"
      role="switch"
      aria-checked={available}
      aria-label={`Disponível: ${optionName}`}
      aria-busy={pending || undefined}
      onClick={toggle}
      className="focus-visible:ring-brand-500 flex min-h-16 w-[5.25rem] shrink-0 flex-col items-center justify-center gap-1 rounded-lg bg-transparent focus-visible:ring-2 focus-visible:outline-none"
    >
      <span
        className={cn(
          'flex h-[1.625rem] w-11 items-center rounded-full p-[3px] transition-colors duration-150',
          available ? 'bg-[#276B43] dark:bg-[#3E9B66]' : 'bg-[#8A8176] dark:bg-[#746B60]',
        )}
        aria-hidden="true"
      >
        <span
          className={cn(
            'size-5 rounded-full bg-white shadow-[0_1px_2px_rgb(0_0_0/0.3)] transition-transform duration-150',
            available && 'translate-x-[1.125rem]',
          )}
        />
      </span>
      <span className={cn('text-xs font-semibold', available ? 'text-success' : 'text-warning')}>
        {available ? 'Disponível' : 'Pausado'}
      </span>
    </button>
  );
}
