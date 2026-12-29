'use client';

import { Loader2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { formatCurrency } from '@/lib/utils';

import { setOpeningFloatAction } from '../actions';
import { CONNECTION_ERROR } from '../use-store-day';
import { Card, MoneyField, moneyText, parseMoney } from './parts';

/** Pedido uma vez por dia. Não impede a loja de vender. */
export function OpeningFloat({
  storeId,
  date,
  current,
  suggestedCents,
  onSaved,
}: {
  storeId: string;
  date: string;
  /** Preenchido ao corrigir. */
  current: number | null;
  suggestedCents: number | null;
  onSaved: () => unknown;
}) {
  const [amount, setAmount] = useState(current === null ? '' : moneyText(current));
  const [busy, setBusy] = useState(false);
  const amountCents = parseMoney(amount);

  async function save(value: number) {
    setBusy(true);
    const result = await setOpeningFloatAction({ storeId, date, amountCents: value }).catch(
      () => null,
    );
    if (result?.success) await onSaved();
    else toast.error(result ? result.error.message : CONNECTION_ERROR);
    setBusy(false);
  }

  return (
    <Card label="Troco na abertura" className="space-y-3 py-4">
      <MoneyField
        label="Com quanto o caixa começou?"
        value={amount}
        onChange={setAmount}
        disabled={busy}
        hint="Conte só o dinheiro. Se começou vazio, escreva 0."
      />
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          disabled={amountCents === null || busy}
          aria-busy={busy}
          onClick={() => void save(amountCents!)}
        >
          {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
          Salvar troco
        </Button>
        {suggestedCents !== null && current === null ? (
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => void save(suggestedCents)}
          >
            Usar {formatCurrency(suggestedCents)} do último fechamento
          </Button>
        ) : null}
      </div>
    </Card>
  );
}
