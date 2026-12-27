'use client';

import { useCallback, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Check, Info, PackageCheck } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { STALE_ACTIVE_ORDER_HOURS } from '@/domain/orders/order-lateness';
import { useCashHolder } from '@/features/deliveries/components/cash-holder';
import { STALE_ORDERS_MAX, STALE_ORDERS_PAGE_SIZE } from '@/features/orders/query-constants';
import { useOrderRealtime } from '@/hooks/use-order-realtime';
import { useStaleOrders } from '@/hooks/use-orders';
import { invalidateOperationalOrderData } from '@/lib/query/invalidation';
import { formatCurrency } from '@/lib/utils';
import type { OrderBoardItemDTO } from '@/types/order-query';

import { StaleOrderList } from './stale-order-list';

const OrderDetailModal = dynamic(
  () => import('./order-detail-modal').then((module) => module.OrderDetailModal),
  { ssr: false },
);

function pedidos(count: number) {
  return `${count} ${count === 1 ? 'pedido' : 'pedidos'}`;
}

/** Página dos pedidos abertos há mais de 24 h. Nada aqui muda sem a pessoa confirmar. */
export function StaleOrdersPage({
  storeId,
  authorizationScope,
  timeZone,
}: {
  storeId: string;
  authorizationScope: string;
  timeZone: string;
}) {
  const queryClient = useQueryClient();
  const cash = useCashHolder();
  const [limit, setLimit] = useState(STALE_ORDERS_PAGE_SIZE);
  const query = useStaleOrders(storeId, authorizationScope, limit);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [showReady, setShowReady] = useState(false);
  // A lista confirmada é a que estava na tela ao abrir a pergunta, mesmo se outro aparelho mexer.
  const [confirming, setConfirming] = useState<OrderBoardItemDTO[]>([]);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  const refresh = useCallback(
    () => void invalidateOperationalOrderData(queryClient, { storeId }).catch(() => undefined),
    [queryClient, storeId],
  );
  const refreshWhenIdle = () => {
    if (!progress) refresh();
  };
  useOrderRealtime(storeId, {
    onNewOrder: () => undefined,
    onOrderUpdated: refreshWhenIdle,
    onPaymentUpdated: refreshWhenIdle,
    onReconcileRequired: refreshWhenIdle,
  });

  async function completeAll() {
    const targets = confirming;
    let completed = 0;
    let failed = 0;
    setProgress({ done: 0, total: targets.length });
    try {
      // Um por vez: o servidor confere a versão de cada pedido.
      for (const order of targets) {
        try {
          const result = await cash.complete({
            orderId: order.id,
            expectedVersion: order.version,
          });
          if (result.success) completed += 1;
          else failed += 1;
        } catch {
          failed += 1;
        }
        setProgress({ done: completed + failed, total: targets.length });
      }
    } finally {
      setProgress(null);
      refresh();
    }
    if (completed > 0) {
      toast.success(
        completed === 1 ? '1 pedido antigo concluído.' : `${completed} pedidos antigos concluídos.`,
      );
    }
    if (failed > 0) {
      toast.error(
        `${pedidos(failed)} não ${failed === 1 ? 'foi concluído' : 'foram concluídos'}. Abra cada um para ver o motivo.`,
      );
    }
  }

  function closeDetails() {
    const previous = selectedOrderId;
    setSelectedOrderId(null);
    window.requestAnimationFrame(() =>
      document
        .querySelector<HTMLElement>(`[data-order-trigger="${previous}"]`)
        ?.focus({ preventScroll: true }),
    );
  }

  const data = query.data;
  const ready = data?.ready ?? [];
  const canComplete = ready.some((order) => order.nextActionLabel);
  const total = data ? data.readyTotal + data.pendingTotal : 0;
  const loaded = data ? data.ready.length + data.pending.length : 0;
  const now = query.dataUpdatedAt;

  return (
    <div className="max-w-3xl space-y-4">
      <header className="flex items-center gap-2">
        <Button asChild variant="ghost" size="icon" className="-ml-2 size-11 shrink-0">
          <Link href="/dashboard/orders" aria-label="Voltar para Pedidos">
            <ArrowLeft className="size-5!" aria-hidden="true" />
          </Link>
        </Button>
        <div className="min-w-0">
          <h1 className="text-text-primary text-2xl leading-8 font-bold">Pedidos antigos</h1>
          <p className="text-text-secondary text-[0.9375rem]">
            Parados há mais de {STALE_ACTIVE_ORDER_HOURS}&nbsp;h
          </p>
        </div>
      </header>

      {query.error && !data ? (
        <div className="border-error/30 bg-error-light rounded-xl border px-4 py-8 text-center">
          <p className="text-error font-semibold">Não foi possível carregar os pedidos antigos.</p>
          <Button variant="outline" className="mt-4 h-11" onClick={() => void query.refetch()}>
            Tentar novamente
          </Button>
        </div>
      ) : !data ? (
        <div
          role="status"
          aria-label="Carregando pedidos antigos"
          className="bg-surface-tertiary h-48 animate-pulse rounded-[0.875rem]"
        />
      ) : total === 0 ? (
        <div className="border-border bg-surface rounded-[0.875rem] border px-4 py-10 text-center">
          <span className="bg-success-light text-success mx-auto flex size-12 items-center justify-center rounded-xl">
            <Check className="size-6" aria-hidden="true" />
          </span>
          <p className="text-text-primary mt-3 text-base font-bold">Nenhum pedido antigo</p>
          <p className="text-text-secondary mt-1 text-[0.9375rem]">
            Todos os pedidos abertos são das últimas {STALE_ACTIVE_ORDER_HOURS}&nbsp;h.
          </p>
        </div>
      ) : (
        <>
          {ready.length > 0 ? (
            <section
              aria-labelledby="stale-ready-title"
              className="border-border bg-surface rounded-[0.875rem] border p-4"
            >
              <div className="flex items-center gap-3">
                <span className="bg-success-light text-success flex size-12 shrink-0 items-center justify-center rounded-xl">
                  <PackageCheck className="size-6" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <h2
                    id="stale-ready-title"
                    className="text-text-primary text-base leading-6 font-bold"
                  >
                    {data.readyTotal === 1
                      ? '1 saiu para entrega e já está pago'
                      : `${data.readyTotal} saíram para entrega e já estão pagos`}
                  </h2>
                  <p className="text-text-secondary text-[0.9375rem]">Falta só concluir</p>
                </div>
              </div>
              <div className="mt-4 flex gap-2.5 md:max-w-md">
                <Button
                  type="button"
                  variant="outline"
                  className="h-12 flex-1 rounded-xl text-base font-bold"
                  aria-expanded={showReady}
                  onClick={() => setShowReady((shown) => !shown)}
                >
                  {showReady ? 'Esconder' : ready.length === 1 ? 'Ver' : `Ver os ${ready.length}`}
                </Button>
                {canComplete ? (
                  <Button
                    type="button"
                    className="bg-garrafa-900 hover:bg-garrafa-800 h-12 flex-1 rounded-xl text-base font-bold text-white"
                    disabled={progress !== null}
                    onClick={() => {
                      setConfirming(ready);
                      setConfirmOpen(true);
                    }}
                  >
                    Concluir {ready.length}
                  </Button>
                ) : null}
              </div>
              {showReady ? (
                <div className="mt-4">
                  <StaleOrderList
                    orders={ready}
                    now={now}
                    selectedOrderId={selectedOrderId}
                    label="Saíram para entrega e já estão pagos"
                    onSelect={setSelectedOrderId}
                  />
                </div>
              ) : null}
            </section>
          ) : null}

          {data.pendingTotal > 0 ? (
            <section aria-labelledby="stale-pending-title" className="space-y-3">
              <h2 id="stale-pending-title" className="text-text-primary text-lg font-bold">
                {data.pendingTotal} {data.pendingTotal === 1 ? 'precisa' : 'precisam'} de você
              </h2>
              <StaleOrderList
                orders={data.pending}
                now={now}
                selectedOrderId={selectedOrderId}
                label="Pedidos para resolver um a um"
                onSelect={setSelectedOrderId}
              />
            </section>
          ) : null}

          {loaded < total && limit < STALE_ORDERS_MAX ? (
            <Button
              type="button"
              variant="outline"
              className="h-11 rounded-xl"
              disabled={query.isFetching}
              onClick={() =>
                setLimit((current) => Math.min(current + STALE_ORDERS_PAGE_SIZE, STALE_ORDERS_MAX))
              }
            >
              Ver mais · {loaded} de {total}
            </Button>
          ) : null}

          <p className="text-text-secondary flex gap-2.5 text-[0.9375rem]">
            <Info className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
            Abra o pedido para continuar ou cancelar. Nada muda sozinho.
          </p>
        </>
      )}

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={`Concluir ${pedidos(confirming.length)}?`}
        description="Eles entram no Histórico de hoje como entregues. O pagamento já está registrado e não muda."
        confirmLabel={`Concluir ${confirming.length}`}
        confirmClassName="bg-garrafa-900 hover:bg-garrafa-800 text-white"
        cancelLabel="Voltar"
        pendingLabel={
          progress
            ? `Concluindo ${Math.min(progress.done + 1, progress.total)} de ${progress.total}…`
            : 'Concluindo…'
        }
        onConfirm={completeAll}
      >
        <ul
          aria-label="Pedidos que serão concluídos"
          tabIndex={0}
          className="border-border divide-border focus-visible:ring-brand-500 max-h-[40dvh] divide-y overflow-y-auto rounded-xl border focus-visible:ring-2 focus-visible:outline-none"
        >
          {confirming.map((order) => (
            <li key={order.id} className="flex items-center gap-3 px-3.5 py-2.5 text-[0.9375rem]">
              <span className="min-w-0 flex-1 truncate font-semibold">
                #{order.orderNumber} · {order.customerDisplayName}
              </span>
              <span className="shrink-0">{formatCurrency(order.total)}</span>
            </li>
          ))}
        </ul>
      </ConfirmDialog>
      {cash.dialog}

      {selectedOrderId ? (
        <OrderDetailModal
          orderId={selectedOrderId}
          storeId={storeId}
          authorizationScope={authorizationScope}
          timeZone={timeZone}
          open
          onOrderChanged={refresh}
          onOpenChange={(open) => {
            if (!open) closeDetails();
          }}
        />
      ) : null}
    </div>
  );
}
