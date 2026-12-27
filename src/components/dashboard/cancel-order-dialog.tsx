'use client';

import { useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Loader2, X } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import type { CancelOrderInput } from '@/features/orders/schemas';

export const CANCEL_REASONS: Array<{ value: CancelOrderInput['reasonCode']; label: string }> = [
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
  /** Aberto pelo menu do pedido ou pelo "Recusar" do rodapé. */
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Pedido novo: a loja recusa em vez de cancelar. */
  refusing?: boolean;
  /** Pix automático pago: o cancelamento reembolsa o cliente no Mercado Pago. */
  refundOnline?: boolean;
  onConfirm: (
    reasonCode: CancelOrderInput['reasonCode'],
    note: string | undefined,
  ) => Promise<boolean>;
}

export function CancelOrderDialog({
  orderNumber,
  open,
  onOpenChange: setOpen,
  onConfirm,
  refundOnline = false,
  refusing = false,
}: CancelOrderDialogProps) {
  const verb = refusing ? 'recusar' : 'cancelar';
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
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[rgb(20_18_15/0.5)]" />
        <Dialog.Content className="bg-surface fixed top-1/2 left-1/2 z-50 w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 rounded-xl p-5 shadow-lg focus:outline-none">
          <div className="flex items-start justify-between gap-4">
            <div>
              <Dialog.Title className="text-text-primary text-lg font-semibold">
                {refundOnline
                  ? `Devolver o Pix e ${verb} o pedido #${orderNumber}?`
                  : `${refusing ? 'Recusar' : 'Cancelar'} o pedido #${orderNumber}?`}
              </Dialog.Title>
              <Dialog.Description className="text-text-secondary mt-2 text-sm">
                {refundOnline
                  ? 'O valor total do Pix volta para o cliente pelo Mercado Pago e o pedido é encerrado. Não dá para desfazer.'
                  : 'O pedido é encerrado e o cliente vê o cancelamento. O que ainda não foi pago deixa de ser cobrado.'}
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <Button variant="ghost" size="icon" aria-label="Fechar sem cancelar">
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
                {CANCEL_REASONS.map((reason) => (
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
                  ? 'Devolvendo…'
                  : 'Enviando…'
                : refundOnline
                  ? `Devolver e ${verb}`
                  : refusing
                    ? 'Recusar pedido'
                    : 'Cancelar pedido'}
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
