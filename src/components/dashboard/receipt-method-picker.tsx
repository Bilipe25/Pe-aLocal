'use client';

import { Banknote, CreditCard, QrCode, type LucideIcon } from 'lucide-react';
import { useId } from 'react';

import { RECEIPT_METHOD_LABEL } from '@/domain/orders/receipt-methods';
import { cn } from '@/lib/utils';
import type { PaymentMethod } from '@/types';

const METHOD_ICON: Record<PaymentMethod, LucideIcon> = {
  CASH: Banknote,
  PIX: QrCode,
  CARD_ON_DELIVERY: CreditCard,
  CARD_IN_PERSON: CreditCard,
};

/** Dinheiro, Pix e cartão lado a lado, com um só marcado. */
export function ReceiptMethodPicker<Method extends PaymentMethod>({
  legend,
  options,
  value,
  onChange,
}: {
  legend: string;
  options: readonly Method[];
  value: Method | null;
  onChange: (method: Method) => void;
}) {
  const id = useId();
  return (
    <fieldset>
      <legend className="text-text-primary text-sm font-semibold">{legend}</legend>
      <div className="mt-2 grid grid-cols-3 gap-2">
        {options.map((option) => {
          const Icon: LucideIcon = METHOD_ICON[option];
          return (
            <label
              key={option}
              className={cn(
                'border-border text-text-primary has-[input:focus-visible]:ring-brand-600 flex min-h-16 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border px-1 text-sm font-semibold has-[input:focus-visible]:ring-2 has-[input:focus-visible]:ring-offset-2',
                value === option
                  ? 'border-garrafa-900! bg-garrafa-50 text-garrafa-900'
                  : 'hover:bg-surface-secondary',
              )}
            >
              <input
                type="radio"
                name={id}
                value={option}
                checked={value === option}
                onChange={() => onChange(option)}
                className="sr-only"
              />
              <Icon className="size-5" aria-hidden="true" />
              {RECEIPT_METHOD_LABEL[option]}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
