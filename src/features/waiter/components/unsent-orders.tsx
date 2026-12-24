'use client';

import { CloudOff, Loader2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { tableTitle } from '@/domain/waiter-table';

import { discardQueued, retryQueued, reviewQueued, type QueuedOrder } from '../device-orders';
import { useDeviceOrders, useOnline, useWaiter } from '../waiter-context';

function explanation(order: QueuedOrder, online: boolean) {
  if (order.status === 'FAILED') return order.message;
  if (order.status === 'ASK') {
    return 'Ficou mais de 10 minutos sem internet. O cliente ainda quer estes itens?';
  }
  return online ? 'Enviando…' : 'Sem conexão. Vai sozinho quando a internet voltar.';
}

/** Pedidos guardados neste aparelho que a cozinha ainda não recebeu. */
export function UnsentOrders({
  sessionId,
  onReview,
}: {
  /** Só os desta mesa; sem ela, os de todas. */
  sessionId?: string;
  onReview: (sessionId: string) => void;
}) {
  const { device, flush } = useWaiter();
  const online = useOnline();
  const { queue } = useDeviceOrders();
  const orders = queue.filter((order) => !sessionId || order.sessionId === sessionId);
  if (!orders.length) return null;
  return (
    <section aria-label="Pedidos não enviados" className="space-y-2">
      {orders.map((order) => (
        <article
          key={order.id}
          className="border-warning! bg-warning-light text-text-primary rounded-2xl border p-4"
        >
          <h2 className="text-warning flex items-center gap-2 font-bold">
            <CloudOff className="size-5 shrink-0" aria-hidden="true" />
            Não enviado{sessionId ? '' : ` · ${tableTitle(order.tableLabel)}`}
          </h2>
          <ul className="mt-2 text-sm">
            {order.lines.map((line) => (
              <li key={line.lineId}>
                {line.quantity}× {line.label}
                {[...line.details, line.notes].some(Boolean)
                  ? ` (${[...line.details, line.notes].filter(Boolean).join(', ')})`
                  : ''}
              </li>
            ))}
          </ul>
          <p className="mt-2 flex items-center gap-2 text-sm" role="status">
            {order.status === 'WAITING' && online ? (
              <Loader2 className="size-4 shrink-0 animate-spin" aria-hidden="true" />
            ) : null}
            {explanation(order, online)}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {order.status === 'FAILED' ? (
              <Button
                className="h-12 flex-1"
                onClick={() => {
                  reviewQueued(device, order.id);
                  onReview(order.sessionId);
                }}
              >
                Corrigir itens
              </Button>
            ) : (
              <Button
                className="h-12 flex-1"
                onClick={() => {
                  retryQueued(device, order.id);
                  void flush();
                }}
              >
                {order.status === 'ASK' ? 'Enviar para a cozinha' : 'Tentar agora'}
              </Button>
            )}
            <ConfirmDialog
              title="Apagar estes itens?"
              description="Eles saem deste aparelho. Antes, confira na comanda se a cozinha já não recebeu."
              confirmLabel="Apagar"
              destructive
              onConfirm={() => discardQueued(device, order.id)}
              trigger={
                <Button variant="outline" className="h-12">
                  Apagar
                </Button>
              }
            />
          </div>
        </article>
      ))}
      {device.isPersisted() ? null : (
        <p className="text-warning text-sm">
          Este navegador não está guardando os itens. Não feche esta tela antes de enviar.
        </p>
      )}
    </section>
  );
}
