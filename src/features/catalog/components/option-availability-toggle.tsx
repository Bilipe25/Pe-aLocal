'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';

import { setOptionAvailabilityAction } from '@/features/catalog/catalog-tools-actions';

/** Pausa ou reativa uma opção com um toque, sem abrir o formulário. */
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
  const [available, setAvailable] = useState(isAvailable);
  const [busy, setBusy] = useState(false);

  async function toggle() {
    const next = !available;
    setAvailable(next);
    setBusy(true);
    const result = await setOptionAvailabilityAction(optionId, next);
    setBusy(false);
    if (!result.success) {
      setAvailable(!next);
      toast.error(result.error.message);
      return;
    }
    toast.success(next ? `${optionName} disponível.` : `${optionName} pausado.`);
    router.refresh();
  }

  return (
    <button
      type="button"
      onClick={toggle}
      disabled={busy}
      aria-pressed={!available}
      aria-label={available ? `Pausar ${optionName}` : `Reativar ${optionName}`}
      className={`inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors ${
        available
          ? 'bg-success-light text-success hover:bg-success/15'
          : 'bg-warning-light text-warning hover:bg-warning/15'
      }`}
    >
      {busy ? (
        <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
      ) : (
        <span
          className={`h-1.5 w-1.5 rounded-full ${available ? 'bg-success' : 'bg-warning'}`}
          aria-hidden="true"
        />
      )}
      {available ? 'Disponível' : 'Pausado'}
    </button>
  );
}
