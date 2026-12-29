'use client';

import { useState, useTransition } from 'react';
import { toast } from 'sonner';

import { Switch } from '@/components/ui/switch';
import { setDayClosingEnabledAction } from '@/features/store-day/actions';

/** Liga o Fechamento do dia em uma loja por vez, durante o piloto. */
export function DayClosingSwitch({
  tenantId,
  storeId,
  enabled,
}: {
  tenantId: string;
  storeId: string;
  enabled: boolean;
}) {
  const [checked, setChecked] = useState(enabled);
  const [pending, startTransition] = useTransition();

  function change(next: boolean) {
    setChecked(next);
    startTransition(async () => {
      const result = await setDayClosingEnabledAction(tenantId, storeId, next).catch(() => null);
      if (result?.success) {
        toast.success(next ? 'Fechamento do dia ligado.' : 'Fechamento do dia desligado.');
        return;
      }
      setChecked(!next);
      toast.error(result?.error.message ?? 'Sem conexão. Tente de novo.');
    });
  }

  return (
    <section className="border-border bg-surface flex items-start justify-between gap-4 rounded-xl border p-6 shadow-sm">
      <div>
        <h2 className="text-text-primary font-semibold" id="day-closing-title">
          Fechamento do dia
        </h2>
        <p className="text-text-secondary mt-1 max-w-2xl text-sm" id="day-closing-help">
          Mostra ao dono e ao gerente quanto a loja vendeu, onde está o dinheiro e se o caixa bateu.
          Vale a partir do dia em que for ligado. Desligar esconde as telas e não apaga nada.
        </p>
      </div>
      <Switch
        checked={checked}
        onCheckedChange={change}
        disabled={pending}
        aria-labelledby="day-closing-title"
        aria-describedby="day-closing-help"
      />
    </section>
  );
}
