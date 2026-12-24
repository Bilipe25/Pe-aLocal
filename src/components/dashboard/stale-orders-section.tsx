'use client';

import { useCashHolder } from '@/features/deliveries/components/cash-holder';
import { useState } from 'react';
import { Archive, ChevronDown } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { STALE_ACTIVE_ORDER_HOURS } from '@/domain/orders/order-board-transition';
import { getNextOperationalAction } from '@/domain/orders/order-workflow';
import { completeOrderAction } from '@/features/orders/admin-actions';
import { invalidateOperationalOrderData } from '@/lib/query/invalidation';
import { applyConfirmedOrderTransition } from '@/lib/query/order-cache';
import type { OrderBoardItemDTO, OrderOperationalSlaConfigDTO } from '@/types/order-query';

import { OrderCard } from './order-card';
import { OrderCardPrimaryAction } from './order-card-primary-action';

const COMPLETE_ACTIONS = new Set(['COMPLETE_DELIVERY', 'COMPLETE_PICKUP', 'COMPLETE_DINE_IN']);

/** Pedidos que já podem ser concluídos direto (prontos ou em entrega, pagamento resolvido). */
export function completableStaleOrders(items: OrderBoardItemDTO[]) {
  return items.filter((order) => {
    if (!order.nextActionLabel || order.status === 'AWAITING_PAYMENT') return false;
    const action = getNextOperationalAction(order);
    return action ? COMPLETE_ACTIONS.has(action) : false;
  });
}

function pedidos(count: number) {
  return `${count} ${count === 1 ? 'pedido' : 'pedidos'}`;
}

/**
 * Pedidos ativos parados há mais de 24 h ficam aqui, fora das colunas, para não
 * esconder os pedidos de hoje. Quase sempre já foram entregues e ninguém concluiu.
 */
export function StaleOrdersSection({
  stale,
  storeId,
  authorizationScope,
  operationalSla,
  timeZone,
  selectedOrderId,
  onSelect,
  onOrderChanged,
  expanded = false,
}: {
  stale: { items: OrderBoardItemDTO[]; total: number };
  storeId: string;
  authorizationScope: string;
  operationalSla?: OrderOperationalSlaConfigDTO;
  timeZone: string;
  selectedOrderId: string | null;
  onSelect: (orderId: string) => void;
  onOrderChanged: (orderId: string) => void;
  expanded?: boolean;
}) {
  const queryClient = useQueryClient();
  const cash = useCashHolder();
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const completable = completableStaleOrders(stale.items);

  async function completeAll() {
    const targets = completable;
    let completed = 0;
    let failed = 0;
    setProgress({ done: 0, total: targets.length });
    try {
      // Um por vez: cada conclusão confere a versão do pedido no servidor.
      for (const order of targets) {
        try {
          const result = await (
            order.modality === 'DELIVERY' ? cash.complete : completeOrderAction
          )({
            orderId: order.id,
            expectedVersion: order.version,
          });
          if (result.success) {
            completed += 1;
            applyConfirmedOrderTransition(queryClient, storeId, {
              orderId: result.data.orderId,
              status: result.data.status,
              paymentStatus: result.data.paymentStatus,
              version: result.data.version,
              statusChangedAt: result.data.statusChangedAt,
            });
            onOrderChanged(order.id);
          } else {
            failed += 1;
          }
        } catch {
          failed += 1;
        }
        setProgress({ done: completed + failed, total: targets.length });
      }
    } finally {
      setProgress(null);
      void invalidateOperationalOrderData(queryClient, { storeId }).catch(() => undefined);
    }
    if (completed > 0) {
      toast.success(
        completed === 1 ? '1 pedido antigo concluído.' : `${completed} pedidos antigos concluídos.`,
      );
    }
    if (failed > 0) {
      toast.error(
        `${pedidos(failed)} não ${failed === 1 ? 'pôde' : 'puderam'} ser ${failed === 1 ? 'concluído' : 'concluídos'}. Abra cada um para ver o motivo.`,
      );
    }
    return failed === 0;
  }

  if (stale.total === 0) return null;

  return (
    <details
      open={expanded || undefined}
      id="orders-stale-section"
      className="border-border bg-surface group max-w-[45rem] rounded-[0.875rem] border"
      data-testid="orders-stale-section"
    >
      <summary className="hover:bg-surface-secondary flex min-h-[4.25rem] cursor-pointer list-none items-center gap-3 rounded-xl px-4 py-3 [&::-webkit-details-marker]:hidden">
        <span className="bg-warning-light text-warning flex size-10 shrink-0 items-center justify-center rounded-[0.625rem]">
          <Archive className="size-5" aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1 text-sm">
          <strong className="text-text-primary block text-[0.9375rem] font-semibold">
            {pedidos(stale.total)} {stale.total === 1 ? 'aberto' : 'abertos'} há mais de{' '}
            {STALE_ACTIVE_ORDER_HOURS} h
          </strong>
          <span className="text-text-secondary">
            Fora das colunas para não esconder os pedidos de hoje.
          </span>
        </span>
        <span className="border-border text-text-primary inline-flex h-10 shrink-0 items-center gap-1.5 rounded-[0.625rem] border px-3.5 text-sm font-semibold">
          <span className="group-open:hidden">Revisar</span>
          <span className="hidden group-open:inline">Fechar</span>
          <ChevronDown
            className="text-text-secondary size-4 transition-transform group-open:rotate-180"
            aria-hidden="true"
          />
        </span>
      </summary>
      <div className="border-border border-t p-3">
        {completable.length > 0 ? (
          <div className="mb-3 flex flex-wrap items-center gap-2">
            {cash.dialog}
            <ConfirmDialog
              title={`Concluir ${pedidos(completable.length)} antigos?`}
              description={`Os pedidos prontos ou em entrega com pagamento resolvido saem do quadro como entregues. Dinheiro e cartão na entrega ficam registrados como recebidos. As vendas continuam contadas no dia em que cada pedido foi feito.`}
              confirmLabel="Concluir pedidos"
              pendingLabel={
                progress ? `Concluindo ${progress.done + 1} de ${progress.total}…` : 'Concluindo…'
              }
              onConfirm={completeAll}
              trigger={
                <Button type="button" size="sm" disabled={progress !== null}>
                  Concluir {pedidos(completable.length)} já{' '}
                  {completable.length === 1 ? 'entregue' : 'entregues'}
                </Button>
              }
            />
            {completable.length < stale.items.length ? (
              <p className="text-text-secondary text-xs">
                Os demais precisam de outra etapa antes (aceite, preparo ou pagamento).
              </p>
            ) : null}
          </div>
        ) : null}
        <div className="flex gap-3 overflow-x-auto pb-1">
          {stale.items.map((order) => (
            <div key={order.id} className="w-72 shrink-0">
              <OrderCard
                order={order}
                operationalSla={operationalSla}
                timeZone={timeZone}
                onClick={() => onSelect(order.id)}
                selected={selectedOrderId === order.id}
                footer={
                  <OrderCardPrimaryAction
                    order={order}
                    storeId={storeId}
                    authorizationScope={authorizationScope}
                    onOrderChanged={onOrderChanged}
                  />
                }
              />
            </div>
          ))}
        </div>
        {stale.total > stale.items.length ? (
          <p className="text-text-secondary mt-2 text-xs">
            Mostrando os {stale.items.length} mais antigos de {stale.total}.
          </p>
        ) : null}
      </div>
    </details>
  );
}
