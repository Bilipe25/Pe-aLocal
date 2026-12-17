'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, Pencil } from 'lucide-react';
import { toast } from 'sonner';

import { updateProductPriceAction } from '@/features/catalog/catalog-tools-actions';
import { parsePriceToCents } from '@/domain/catalog/csv-import';
import { formatCurrency } from '@/lib/utils';

/** Preço na lista do catálogo: toque para editar, Enter salva e Esc cancela. */
export function InlinePriceEditor({
  productId,
  productName,
  price,
  className = '',
}: {
  productId: string;
  productName: string;
  price: number;
  className?: string;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState('');
  const [saving, setSaving] = useState(false);
  const [shown, setShown] = useState(price);

  function start() {
    setValue((shown / 100).toFixed(2).replace('.', ','));
    setEditing(true);
  }

  async function save() {
    const cents = parsePriceToCents(value);
    if (cents === null) {
      toast.error('Preço inválido. Use o formato 29,90.');
      return;
    }
    setEditing(false);
    if (cents === shown) return;
    const previous = shown;
    setShown(cents);
    setSaving(true);
    const result = await updateProductPriceAction(productId, cents / 100);
    setSaving(false);
    if (!result.success) {
      setShown(previous);
      toast.error(result.error.message);
      return;
    }
    toast.success(`${productName}: ${formatCurrency(cents)}`);
    router.refresh();
  }

  if (editing) {
    return (
      <span className={`relative z-10 inline-flex items-center gap-1 ${className}`}>
        <span className="text-text-secondary text-sm">R$</span>
        <input
          autoFocus
          inputMode="decimal"
          aria-label={`Novo preço de ${productName}`}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          onBlur={save}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              void save();
            } else if (event.key === 'Escape') {
              setEditing(false);
            }
          }}
          className="border-brand-500 bg-surface text-text-primary h-9 w-24 rounded-md border px-2 font-mono text-sm font-bold focus:outline-none"
        />
      </span>
    );
  }

  return (
    <button
      type="button"
      onClick={start}
      aria-label={`Editar preço de ${productName}: ${formatCurrency(shown)}`}
      title="Editar preço"
      className={`group text-text-primary hover:bg-surface-secondary focus-visible:ring-brand-500 relative z-10 inline-flex min-h-11 items-center gap-1.5 rounded-md px-2 font-mono font-bold whitespace-nowrap focus-visible:ring-2 focus-visible:outline-none ${className}`}
    >
      {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : null}
      {formatCurrency(shown)}
      <Pencil
        className="text-text-muted h-3.5 w-3.5 opacity-60 group-hover:opacity-100"
        aria-hidden="true"
      />
    </button>
  );
}
