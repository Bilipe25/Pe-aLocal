'use client';

import * as Dialog from '@radix-ui/react-dialog';
import { Loader2, X } from 'lucide-react';
import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn, formatCurrency } from '@/lib/utils';

import { registerCashMovementAction } from '../actions';
import { CONNECTION_ERROR } from '../use-store-day';
import { MoneyField, Notice, parseMoney } from './parts';

export function ClosingSheet({
  open,
  onOpenChange,
  title,
  description,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="panel-backdrop bg-tinta/50 fixed inset-0 z-40" />
        <Dialog.Content
          className="panel-motion panel-motion-sheet bg-surface text-text-primary fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[92dvh] w-full max-w-xl flex-col rounded-t-2xl shadow-lg focus:outline-none sm:top-1/2 sm:bottom-auto sm:-translate-y-1/2 sm:rounded-xl"
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            (event.currentTarget as HTMLElement | null)?.focus();
          }}
        >
          <header className="flex items-start justify-between gap-3 p-4 pb-3">
            <div className="min-w-0">
              <Dialog.Title className="text-lg font-bold">{title}</Dialog.Title>
              <Dialog.Description className="text-text-secondary mt-0.5 text-sm">
                {description}
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <Button variant="ghost" size="icon" aria-label={`Fechar ${title}`}>
                <X aria-hidden="true" />
              </Button>
            </Dialog.Close>
          </header>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex gap-2">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={value === option.value}
          onClick={() => onChange(option.value)}
          className={cn(
            'focus-visible:ring-brand-600 min-h-12 flex-1 rounded-xl border px-3 font-semibold focus-visible:ring-2 focus-visible:outline-none',
            value === option.value
              ? 'border-garrafa-900 bg-garrafa-900 text-white'
              : 'border-border bg-surface text-text-primary',
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** Tirar ou colocar dinheiro no caixa. Quem lança fica registrado; nenhum total aparece aqui. */
export function CashMovementSheet({
  storeId,
  date,
  open,
  onOpenChange,
  onSaved,
}: {
  storeId: string;
  /** Só ao fechar depois um dia esquecido. */
  date?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved?: () => void;
}) {
  return (
    <ClosingSheet
      open={open}
      onOpenChange={onOpenChange}
      title="Tirar ou colocar dinheiro"
      description="Dinheiro que saiu ou entrou no caixa sem ser venda."
    >
      <MovementForm
        storeId={storeId}
        date={date}
        onSaved={() => {
          onOpenChange(false);
          onSaved?.();
        }}
      />
    </ClosingSheet>
  );
}

function MovementForm({
  storeId,
  date,
  onSaved,
}: {
  storeId: string;
  date?: string;
  onSaved: () => void;
}) {
  // O mesmo número até ser aceito: se a resposta se perder, repetir não lança duas vezes.
  const id = useRef(crypto.randomUUID());
  const [direction, setDirection] = useState<'OUT' | 'IN'>('OUT');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const amountCents = parseMoney(amount);
  const valid = Boolean(amountCents) && Boolean(reason.trim());

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    const result = await registerCashMovementAction({
      storeId,
      id: id.current,
      direction,
      amountCents,
      reason,
      date,
    }).catch(() => null);
    setBusy(false);
    if (!result?.success) {
      setError(result ? result.error.message : CONNECTION_ERROR);
      return;
    }
    toast.success(
      `${direction === 'OUT' ? 'Retirada' : 'Entrada'} de ${formatCurrency(amountCents!)} lançada.`,
    );
    onSaved();
  }

  return (
    <form
      onSubmit={save}
      className="space-y-4 overflow-y-auto p-4 pt-0 pb-[calc(1rem+env(safe-area-inset-bottom))]"
    >
      <Choice
        label="Tipo"
        value={direction}
        onChange={setDirection}
        options={[
          { value: 'OUT', label: 'Retirada' },
          { value: 'IN', label: 'Entrada' },
        ]}
      />
      <MoneyField label="Valor" value={amount} onChange={setAmount} disabled={busy} />
      <div>
        <Label htmlFor="cash-movement-reason" className="mb-2 block font-semibold">
          Motivo
        </Label>
        <Input
          id="cash-movement-reason"
          value={reason}
          maxLength={200}
          disabled={busy}
          placeholder={direction === 'OUT' ? 'Ex.: gás' : 'Ex.: troco extra'}
          onChange={(event) => setReason(event.target.value)}
        />
      </div>
      {error ? <Notice tone="error">{error}</Notice> : null}
      <Button type="submit" size="lg" className="w-full" disabled={!valid || busy} aria-busy={busy}>
        {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
        {direction === 'OUT' ? 'Lançar retirada' : 'Lançar entrada'}
      </Button>
    </form>
  );
}
