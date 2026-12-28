'use client';

import { createContext, useContext, useState, type ReactNode } from 'react';

import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { receiptOptions, type ReceiptMethodsByModality } from '@/domain/orders/receipt-methods';
import type { OrderModality, PaymentMethod } from '@/types';

import { ReceiptMethodPicker } from './receipt-method-picker';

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
      <ReceiptMethodPicker
        legend="Como o cliente pagou?"
        options={options}
        value={method}
        onChange={setChosen}
      />
    </ConfirmDialog>
  );
}
