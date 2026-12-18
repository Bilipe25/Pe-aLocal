'use client';

import { useState, type ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Loader2, X } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import type { CancelOrderInput } from '@/features/orders/schemas';

const REASONS: Array<{ value: CancelOrderInput['reasonCode']; label: string }> = [
  { value: 'CUSTOMER_REQUEST', label: 'Solicitação do cliente' },
  { value: 'PRODUCT_UNAVAILABLE', label: 'Produto indisponível' },
  { value: 'STORE_UNABLE_TO_FULFILL', label: 'Loja não consegue atender' },
  { value: 'ADDRESS_PROBLEM', label: 'Problema com o endereço' },
  { value: 'PAYMENT_NOT_IDENTIFIED', label: 'Pagamento não identificado' },
  { value: 'DUPLICATE_ORDER', label: 'Pedido duplicado' },
  { value: 'FRAUD_SUSPECTED', label: 'Suspeita de fraude' },
  { value: 'OTHER', label: 'Outro' },
];

interface CancelOrderDialogProps {
  orderNumber: number;
  trigger: ReactNode;
  /** Pix automático pago: o cancelamento reembolsa o cliente no Mercado Pago. */
  refundOnline?: boolean;
  onConfirm: (
    reasonCode: CancelOrderInput['reasonCode'],
    note: string | undefined,
  ) => Promise<boolean>;
}

export function CancelOrderDialog({
  orderNumber,
  trigger,
  onConfirm,
  refundOnline = false,
}: CancelOrderDialogProps) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [reasonCode, setReasonCode] = useState<CancelOrderInput['reasonCode'] | ''>('');
  const [note, setNote] = useState('');
  const noteRequired = reasonCode === 'OTHER';
  const canSubmit = Boolean(reasonCode) && (!noteRequired || Boolean(note.trim()));

  async function handleConfirm() {
    if (!reasonCode || !canSubmit) return;
    setPending(true);
    try {
      const confirmed = await onConfirm(reasonCode, note.trim() || undefined);
      if (confirmed) {
        setOpen(false);
        setReasonCode('');
        setNote('');
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[rgb(20_18_15/0.5)]" />
        <Dialog.Content className="bg-surface fixed top-1/2 left-1/2 z-50 w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 rounded-xl p-5 shadow-lg focus:outline-none">
          <div className="flex items-start justify-between gap-4">
            <div>
              <Dialog.Title className="text-text-primary text-lg font-semibold">
                {refundOnline
                  ? `Reembolsar e cancelar o pedido #${orderNumber}?`
                  : `Cancelar o pedido #${orderNumber}?`}
              </Dialog.Title>
              <Dialog.Description className="text-text-secondary mt-2 text-sm">
                {refundOnline
                  ? 'O valor total do Pix volta para o cliente pelo Mercado Pago e o pedido é encerrado. Não dá para desfazer.'
                  : 'O pedido será encerrado. Pagamentos pendentes também serão cancelados; pedidos pagos exigem reembolso antes desta ação.'}
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <Button variant="ghost" size="icon" aria-label="Fechar cancelamento">
                <X aria-hidden="true" />
              </Button>
            </Dialog.Close>
          </div>

          <div className="mt-5 space-y-4">
            <div className="space-y-2">
              <Label htmlFor={`cancel-reason-${orderNumber}`}>Motivo</Label>
              <select
                id={`cancel-reason-${orderNumber}`}
                value={reasonCode}
                onChange={(event) =>
                  setReasonCode(event.target.value as CancelOrderInput['reasonCode'] | '')
                }
                className="border-border bg-surface text-text-primary focus-visible:ring-brand-500 h-11 w-full rounded-lg border px-3 text-sm focus-visible:ring-2 focus-visible:outline-none"
                disabled={pending}
              >
                <option value="">Selecione um motivo</option>
                {REASONS.map((reason) => (
                  <option key={reason.value} value={reason.value}>
                    {reason.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2">
              <Label htmlFor={`cancel-note-${orderNumber}`}>
                Observação {noteRequired ? '(obrigatória)' : '(opcional)'}
              </Label>
              <Textarea
                id={`cancel-note-${orderNumber}`}
                value={note}
                onChange={(event) => setNote(event.target.value)}
                maxLength={500}
                rows={4}
                disabled={pending}
                placeholder="Contexto útil para a equipe, sem dados sensíveis desnecessários"
              />
              <p className="text-text-secondary text-right text-xs">{note.length}/500</p>
            </div>
          </div>

          <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Dialog.Close asChild>
              <Button variant="outline" disabled={pending}>
                Voltar
              </Button>
            </Dialog.Close>
            <Button
              variant="destructive"
              disabled={pending || !canSubmit}
              aria-busy={pending}
              onClick={handleConfirm}
            >
              {pending && <Loader2 className="animate-spin" aria-hidden="true" />}
              {pending
                ? refundOnline
                  ? 'Reembolsando…'
                  : 'Cancelando…'
                : refundOnline
                  ? 'Reembolsar e cancelar'
                  : 'Confirmar cancelamento'}
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
