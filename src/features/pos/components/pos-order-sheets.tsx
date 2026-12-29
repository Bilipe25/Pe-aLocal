'use client';

import * as Dialog from '@radix-ui/react-dialog';
import { Clock3, Trash2, X } from 'lucide-react';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { ORDER_STATUS_LABELS } from '@/domain/orders/order-workflow';
import { formatCurrency } from '@/lib/utils';

import { countLabel } from '../pos-client-utils';
import type { PosDraftSummary, Workspace } from '../pos-types';

export function PosDraftsSheet({
  drafts,
  busy,
  open,
  onOpenChange,
  onResume,
  onDiscard,
}: {
  drafts: PosDraftSummary[];
  busy: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onResume: (draftId: string) => void;
  onDiscard: (draftId: string, version: number) => Promise<void>;
}) {
  const [confirmDiscardId, setConfirmDiscardId] = useState<string | null>(null);
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[rgb(20_18_15/0.55)]" />
        <Dialog.Content className="bg-surface fixed inset-y-0 right-0 z-50 w-full max-w-md overflow-y-auto p-5 shadow-xl">
          <div className="flex items-start justify-between gap-4">
            <div>
              <Dialog.Title className="text-xl font-bold">Pedidos guardados</Dialog.Title>
              <Dialog.Description className="text-text-secondary mt-1 text-sm">
                Ao retomar, os preços e o que acabou são conferidos de novo.
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <Button
                variant="ghost"
                size="icon"
                className="size-11 shrink-0"
                aria-label="Fechar pedidos guardados"
              >
                <X />
              </Button>
            </Dialog.Close>
          </div>
          <div className="mt-5 space-y-2" aria-live="polite">
            {drafts.map((draft) => (
              <article key={draft.id} className="border-border rounded-xl border p-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <strong className="block truncate">{draft.customerName}</strong>
                    <span className="text-text-secondary block text-sm">
                      {countLabel(draft.itemCount, 'item', 'itens')} ·{' '}
                      {draft.modality === 'PICKUP'
                        ? 'Retirada'
                        : draft.modality === 'DELIVERY'
                          ? 'Entrega'
                          : 'Mesa'}
                    </span>
                    <small className="text-text-secondary">
                      {draft.terminal ? `${draft.terminal.name} · ` : ''}
                      {draft.createdByName}
                    </small>
                  </div>
                  <Clock3 className="text-brand-600 h-4 w-4 shrink-0" />
                </div>
                <div className="mt-3 flex gap-2">
                  <Button
                    className="min-h-11 flex-1"
                    disabled={busy}
                    onClick={() => onResume(draft.id)}
                  >
                    Retomar
                  </Button>
                  {confirmDiscardId === draft.id ? (
                    <>
                      <Button
                        variant="destructive"
                        disabled={busy}
                        onClick={() => {
                          setConfirmDiscardId(null);
                          void onDiscard(draft.id, draft.version);
                        }}
                      >
                        Descartar
                      </Button>
                      <Button variant="ghost" onClick={() => setConfirmDiscardId(null)}>
                        Manter
                      </Button>
                    </>
                  ) : (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-11 shrink-0"
                      aria-label={`Descartar pedido de ${draft.customerName}`}
                      onClick={() => setConfirmDiscardId(draft.id)}
                    >
                      <Trash2 />
                    </Button>
                  )}
                </div>
              </article>
            ))}
            {drafts.length === 0 ? (
              <div className="border-border text-text-secondary rounded-xl border border-dashed p-6 text-center text-sm">
                Nenhum pedido guardado.
              </div>
            ) : null}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function PosRecentOrdersSheet({
  orders,
  busy,
  open,
  onOpenChange,
  onRepeat,
}: {
  orders: Workspace['operations']['recentOrders'];
  busy: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRepeat: (orderId: string) => void;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[rgb(20_18_15/0.55)]" />
        <Dialog.Content className="bg-surface fixed inset-y-0 right-0 z-50 w-full max-w-md overflow-y-auto p-5 shadow-xl">
          <div className="flex items-start justify-between gap-4">
            <div>
              <Dialog.Title className="text-xl font-bold">Últimos pedidos</Dialog.Title>
              <Dialog.Description className="text-text-secondary mt-1 text-sm">
                Pedidos feitos no PDV desta loja.
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <Button
                variant="ghost"
                size="icon"
                className="size-11 shrink-0"
                aria-label="Fechar últimos pedidos"
              >
                <X />
              </Button>
            </Dialog.Close>
          </div>
          <div className="mt-5 space-y-2">
            {orders.map((order) => (
              <article key={order.id} className="border-border rounded-xl border p-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <strong className="block truncate">
                      #{order.orderNumber} · {order.customerName || 'Sem nome'}
                    </strong>
                    <span className="text-text-secondary text-sm">
                      {countLabel(order._count.items, 'item', 'itens')} ·{' '}
                      {formatCurrency(order.total)}
                    </span>
                    <small className="text-text-secondary block">
                      {[order.posTerminalLabelSnapshot, order.createdBy?.name]
                        .filter(Boolean)
                        .join(' · ')}
                    </small>
                  </div>
                  <span className="bg-kraft rounded-full px-2 py-1 text-xs font-bold">
                    {ORDER_STATUS_LABELS[order.status]}
                  </span>
                </div>
                <Button
                  className="mt-3 min-h-11 w-full"
                  variant="outline"
                  disabled={busy}
                  onClick={() => onRepeat(order.id)}
                >
                  Repetir pedido
                </Button>
              </article>
            ))}
            {orders.length === 0 ? (
              <div className="border-border text-text-secondary rounded-xl border border-dashed p-6 text-center text-sm">
                Nenhum pedido feito no PDV ainda.
              </div>
            ) : null}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
