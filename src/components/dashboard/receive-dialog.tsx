'use client';

import { Banknote, CreditCard, QrCode, type LucideIcon } from 'lucide-react';
import { createContext, useContext, useId, useState, type ReactNode } from 'react';

import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import {
  RECEIPT_METHOD_LABEL,
  receiptOptions,
  type ReceiptMethodsByModality,
} from '@/domain/orders/receipt-methods';
import { cn } from '@/lib/utils';
import type { OrderModality, PaymentMethod } from '@/types';

const NONE: ReceiptMethodsByModality = { PICKUP: [], DELIVERY: [], DINE_IN: [] };
const ReceiptMethodsContext = createContext(NONE);

/** Formas que a loja aceita hoje, já lidas pela página: nenhum card faz consulta por isso. */
export function ReceiptMethodsProvider({
  value,
  children,
}: {
  value: ReceiptMethodsByModality;
  children: ReactNode;
}) {
  return <ReceiptMethodsContext value={value}>{children}</ReceiptMethodsContext>;
}

/** Formas para oferecer ao receber este pedido. */
export function useReceiptOptions(modality: OrderModality, agreed: PaymentMethod) {
  return receiptOptions(useContext(ReceiptMethodsContext)[modality], agreed);
}

const METHOD_ICON: Record<PaymentMethod, LucideIcon> = {
  CASH: Banknote,
  PIX: QrCode,
  CARD_ON_DELIVERY: CreditCard,
  CARD_IN_PERSON: CreditCard,
};

interface ReceiveCopy {
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
}

/** Confirmação de recebimento que pergunta como o cliente pagou de fato. */
export function ReceiveDialog<Method extends PaymentMethod>({
  options,
  agreed,
  copy,
  onConfirm,
  trigger,
  confirmClassName,
  pendingLabel = 'Recebendo…',
}: {
  options: readonly Method[];
  /** Forma combinada no pedido, já marcada; nula quando ninguém combinou nada. */
  agreed: Method | null;
  copy: (method: Method | null) => ReceiveCopy;
  onConfirm: (method: Method) => Promise<boolean | void> | boolean | void;
  trigger: ReactNode;
  confirmClassName?: string;
  pendingLabel?: string;
}) {
  const id = useId();
  const [chosen, setChosen] = useState<Method | null>(null);
  const initial = agreed ?? (options.length === 1 ? options[0]! : null);
  const method = chosen && options.includes(chosen) ? chosen : initial;

  return (
    <ConfirmDialog
      {...copy(method)}
      confirmClassName={confirmClassName}
      pendingLabel={pendingLabel}
      confirmDisabled={!method}
      // Cada abertura começa da forma combinada, não da última tentativa.
      onOpenChange={(open) => {
        if (open) setChosen(null);
      }}
      onConfirm={() => (method ? onConfirm(method) : false)}
      trigger={trigger}
    >
      <fieldset>
        <legend className="text-text-primary text-sm font-semibold">Como o cliente pagou?</legend>
        <div className="mt-2 grid grid-cols-3 gap-2">
          {options.map((option) => {
            const Icon: LucideIcon = METHOD_ICON[option];
            return (
              <label
                key={option}
                className={cn(
                  'border-border text-text-primary has-[input:focus-visible]:ring-brand-600 flex min-h-16 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border px-1 text-sm font-semibold has-[input:focus-visible]:ring-2 has-[input:focus-visible]:ring-offset-2',
                  method === option
                    ? 'border-garrafa-900! bg-garrafa-50 text-garrafa-900'
                    : 'hover:bg-surface-secondary',
                )}
              >
                <input
                  type="radio"
                  name={id}
                  value={option}
                  checked={method === option}
                  onChange={() => setChosen(option)}
                  className="sr-only"
                />
                <Icon className="size-5" aria-hidden="true" />
                {RECEIPT_METHOD_LABEL[option]}
              </label>
            );
          })}
        </div>
      </fieldset>
    </ConfirmDialog>
  );
}
