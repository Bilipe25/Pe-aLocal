'use client';

import {
  AlertCircle,
  CheckCircle2,
  Clock3,
  Package,
  RefreshCw,
  RotateCcw,
  ShoppingBag,
  Trash2,
  Truck,
  XCircle,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import type { OrderStatus } from '@prisma/client';

import { Button } from '@/components/ui/button';
import {
  OrderHistoryCard,
  type OrderHistoryTone,
} from '@/components/storefront/order-history-card';
import { useStorefrontNewLook } from '@/components/storefront/storefront-look-context';
import { useOptionalStorefrontClientState } from '@/components/storefront/storefront-client-state-provider';
import { cn, formatCurrency } from '@/lib/utils';
import { OrderDetailsSheet } from '@/components/storefront/order-details-sheet';
import {
  REPEAT_ORDER_BUSY_LABEL,
  REPEAT_ORDER_LABEL,
  useRepeatOrder,
} from '@/components/storefront/use-repeat-order';
import {
  subscribeToPublicOrderHistoryStorage,
  usePublicOrderHistoryStore,
  type PublicOrderHistoryRecord,
} from '@/stores/public-order-history-store';
import type { CustomerOrderTrackingStateDTO } from '@/types/order-tracking';

const statusPresentation: Record<
  OrderStatus,
  { label: string; icon: LucideIcon; tone: 'info' | 'success' | 'warning' | 'error' }
> = {
  PENDING: { label: 'Recebido', icon: Clock3, tone: 'info' },
  AWAITING_PAYMENT: { label: 'Aguardando pagamento', icon: Clock3, tone: 'warning' },
  CONFIRMED: { label: 'Confirmado', icon: CheckCircle2, tone: 'info' },
  PREPARING: { label: 'Em preparo', icon: Package, tone: 'info' },
  READY: { label: 'Pronto', icon: CheckCircle2, tone: 'success' },
  OUT_FOR_DELIVERY: { label: 'Em entrega', icon: Truck, tone: 'info' },
  DELIVERED: { label: 'Concluído', icon: CheckCircle2, tone: 'success' },
  CANCELLED: { label: 'Cancelado', icon: XCircle, tone: 'error' },
};

const modalityLabels: Record<string, string> = {
  DELIVERY: 'Entrega',
  PICKUP: 'Retirada',
  DINE_IN: 'Mesa',
};

function newLookTone(status: OrderStatus): OrderHistoryTone {
  if (status === 'AWAITING_PAYMENT') return 'waiting';
  if (status === 'DELIVERED') return 'done';
  return status === 'CANCELLED' ? 'cancelled' : 'active';
}

interface PublicOrderHistoryProps {
  storeId: string;
  storeSlug: string;
  excludeOrderNumbers?: number[];
}

type HistoryItem =
  | { record: PublicOrderHistoryRecord; status: 'loading' }
  | {
      record: PublicOrderHistoryRecord;
      status: 'success';
      tracking: CustomerOrderTrackingStateDTO;
    }
  | { record: PublicOrderHistoryRecord; status: 'error'; message: string };

function isTrackingState(value: unknown): value is CustomerOrderTrackingStateDTO {
  if (!value || typeof value !== 'object') return false;
  const state = value as Record<string, unknown>;
  const estimate = state.estimate;

  return (
    typeof state.orderNumber === 'number' &&
    typeof state.modality === 'string' &&
    typeof state.status === 'string' &&
    Object.hasOwn(statusPresentation, state.status) &&
    typeof state.paymentStatus === 'string' &&
    typeof state.version === 'number' &&
    typeof state.statusChangedAt === 'string' &&
    typeof state.updatedAt === 'string' &&
    (estimate === null ||
      (typeof estimate === 'object' &&
        estimate !== null &&
        'label' in estimate &&
        typeof estimate.label === 'string' &&
        'minAt' in estimate &&
        typeof estimate.minAt === 'string' &&
        'maxAt' in estimate &&
        typeof estimate.maxAt === 'string'))
  );
}

const timeFormatter = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' });
const dayFormatter = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short' });

function isSameDay(left: Date, right: Date) {
  return (
    left.getFullYear() === right.getFullYear() &&
    left.getMonth() === right.getMonth() &&
    left.getDate() === right.getDate()
  );
}

/** "Hoje, 14:20", "Ontem, 09:05" ou "16 de dez., 19:40". */
export function formatOrderDate(value: string, now = new Date()) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return 'Data indisponível';
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const day = isSameDay(date, now)
    ? 'Hoje'
    : isSameDay(date, yesterday)
      ? 'Ontem'
      : dayFormatter.format(date);
  return `${day}, ${timeFormatter.format(date)}`;
}

function formatEstimate(estimate: CustomerOrderTrackingStateDTO['estimate']) {
  if (!estimate) return null;
  const min = new Date(estimate.minAt);
  const max = new Date(estimate.maxAt);
  if (!Number.isFinite(min.getTime()) || !Number.isFinite(max.getTime())) return null;
  const minLabel = timeFormatter.format(min);
  const maxLabel = timeFormatter.format(max);
  return `${estimate.label}: ${minLabel === maxLabel ? minLabel : `${minLabel}–${maxLabel}`}`;
}

async function loadTrackingBatch(records: PublicOrderHistoryRecord[], storeSlug: string) {
  const response = await fetch('/api/orders/history', {
    method: 'POST',
    cache: 'no-store',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      storeSlug,
      trackingTokens: records.map((record) => record.trackingToken),
    }),
  });
  if (!response.ok) throw new Error('Falha ao atualizar pedidos');
  const payload: unknown = await response.json();
  if (
    !payload ||
    typeof payload !== 'object' ||
    !('orders' in payload) ||
    !Array.isArray(payload.orders)
  ) {
    throw new Error('Resposta inválida do histórico');
  }
  return payload.orders.map((order) => (isTrackingState(order) ? order : null));
}

export function PublicOrderHistory({
  storeId,
  storeSlug,
  excludeOrderNumbers = [],
}: PublicOrderHistoryProps) {
  const newLook = useStorefrontNewLook();
  const shellState = useOptionalStorefrontClientState();
  const shellManagesStore = shellState?.storeId === storeId && shellState.storeSlug === storeSlug;
  const orders = usePublicOrderHistoryStore((state) => state.orders);
  const setStore = usePublicOrderHistoryStore((state) => state.setStore);
  const removeOrder = usePublicOrderHistoryStore((state) => state.removeOrder);
  const clearOrders = usePublicOrderHistoryStore((state) => state.clearOrders);
  const rememberOrder = usePublicOrderHistoryStore((state) => state.rememberOrder);
  const [items, setItems] = useState<HistoryItem[]>([]);
  const [statusMessage, setStatusMessage] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [selectedToken, setSelectedToken] = useState<string | null>(null);
  const [selectedSummary, setSelectedSummary] = useState<
    | {
        orderNumber: number;
        itemsSummary?: string | null;
        totalCents?: number | null;
        status?: string | null;
      }
    | undefined
  >(undefined);
  const [sheetOpen, setSheetOpen] = useState(false);
  const {
    repeat,
    busyKey: repeatingToken,
    dialog: repeatDialog,
  } = useRepeatOrder({
    storeId,
    storeSlug,
  });

  const handleOpenDetails = (item: Extract<HistoryItem, { status: 'success' }>) => {
    setSelectedToken(item.record.trackingToken);
    setSelectedSummary({
      orderNumber: item.tracking.orderNumber,
      itemsSummary: item.tracking.itemsSummary,
      totalCents: item.tracking.totalCents,
      status: item.tracking.status,
    });
    setSheetOpen(true);
  };

  const handleClearHistory = () => {
    const snapshot = [...orders];
    clearOrders();
    setStatusMessage('Pedidos lembrados removidos deste aparelho.');
    toast('Histórico limpo neste aparelho.', {
      action: {
        label: 'Desfazer',
        onClick: () => {
          for (const record of [...snapshot].reverse()) rememberOrder(record);
          setStatusMessage('Pedidos lembrados restaurados.');
        },
      },
    });
  };

  useEffect(() => {
    if (shellManagesStore) return;
    setStore(storeId, storeSlug);
    return subscribeToPublicOrderHistoryStorage(storeId, storeSlug);
  }, [setStore, shellManagesStore, storeId, storeSlug]);

  useEffect(() => {
    if (orders.length === 0) {
      return;
    }

    let active = true;
    queueMicrotask(() => {
      if (active) setItems(orders.map((record) => ({ record, status: 'loading' })));
    });

    const load = async () => {
      let results: Array<HistoryItem | null>;
      try {
        const trackingStates = await loadTrackingBatch(orders, storeSlug);
        results = orders.map((record, index) => {
          const tracking = trackingStates[index];
          if (!tracking) {
            if (active) removeOrder(record.trackingToken);
            return null;
          }
          return { record, status: 'success', tracking };
        });
      } catch {
        results = orders.map((record) => ({
          record,
          status: 'error',
          message: 'Verifique sua conexão e tente atualizar novamente.',
        }));
      }

      if (active) setItems(results.filter((item): item is HistoryItem => item !== null));
    };

    void load();
    return () => {
      active = false;
    };
  }, [orders, reloadKey, removeOrder, storeSlug]);

  const visibleItems = useMemo(
    () =>
      items.filter(
        (item) =>
          orders.some((order) => order.trackingToken === item.record.trackingToken) &&
          (item.status !== 'success' || !excludeOrderNumbers.includes(item.tracking.orderNumber)),
      ),
    [excludeOrderNumbers, items, orders],
  );

  if (orders.length === 0) {
    return (
      <section className="storefront-public-order-history is-empty">
        <div className="storefront-public-order-history-empty">
          <span className="storefront-public-order-history-empty-icon" aria-hidden="true">
            <ShoppingBag />
          </span>
          <h2>Nenhum pedido por aqui ainda</h2>
          <p>Quando você fizer um pedido, ele aparecerá aqui para você acompanhar.</p>
          <Link
            href={`/${storeSlug}`}
            className="storefront-primary-action storefront-public-order-history-cta"
          >
            Ir para o cardápio
          </Link>
        </div>
        {statusMessage && (
          <p className="sr-only" role="status" aria-live="polite">
            {statusMessage}
          </p>
        )}
      </section>
    );
  }

  const isActiveItem = (item: HistoryItem) =>
    item.status === 'success' &&
    item.tracking.status !== 'DELIVERED' &&
    item.tracking.status !== 'CANCELLED';
  const activeItems = visibleItems.filter(isActiveItem);
  const previousItems = visibleItems.filter((item) => !isActiveItem(item));

  const renderItem = (item: HistoryItem) => {
    const orderKey = item.record.trackingToken;
    if (item.status === 'loading') {
      return (
        <li
          key={orderKey}
          className="storefront-public-order-history-item is-loading"
          aria-busy="true"
        >
          <span className="storefront-public-order-history-icon" aria-hidden="true">
            <RefreshCw />
          </span>
          <span>Atualizando pedido…</span>
        </li>
      );
    }

    if (item.status === 'error') {
      return (
        <li key={orderKey} className="storefront-public-order-history-item is-error">
          <span className="storefront-public-order-history-icon" aria-hidden="true">
            <AlertCircle />
          </span>
          <span className="storefront-public-order-history-details">
            <strong>Pedido lembrado</strong>
            <span>{item.message}</span>
          </span>
          <span className="storefront-public-order-history-error-actions">
            <button
              type="button"
              className="storefront-public-order-history-retry"
              onClick={() => setReloadKey((current) => current + 1)}
            >
              Tentar novamente
            </button>
            <button
              type="button"
              className="storefront-public-order-history-remove"
              onClick={() => removeOrder(item.record.trackingToken)}
              aria-label="Remover pedido lembrado"
            >
              Remover
            </button>
          </span>
        </li>
      );
    }

    const presentation = statusPresentation[item.tracking.status];
    const StatusIcon = presentation.icon;
    const isActive = isActiveItem(item);
    const tone = isActive ? 'active' : presentation.tone;
    const estimateLabel = isActive ? formatEstimate(item.tracking.estimate) : null;

    if (newLook) {
      const { trackingToken, createdAt } = item.record;
      const { orderNumber, status, modality, totalCents, itemsSummary } = item.tracking;
      const repeating = repeatingToken === trackingToken;
      return (
        <OrderHistoryCard
          key={orderKey}
          orderNumber={orderNumber}
          tone={newLookTone(status)}
          status={presentation.label}
          total={totalCents ? formatCurrency(totalCents) : null}
          summary={itemsSummary ?? null}
          estimate={estimateLabel}
          meta={`${formatOrderDate(createdAt)} · ${modalityLabels[modality] ?? 'Retirada'}`}
        >
          {isActive ? (
            <Link
              href={`/${storeSlug}/order/${trackingToken}`}
              className="storefront-primary-action"
              aria-label={`${status === 'AWAITING_PAYMENT' ? 'Pagar' : 'Acompanhar'} pedido ${orderNumber}`}
            >
              {status === 'AWAITING_PAYMENT' ? 'Pagar pedido' : 'Acompanhar'}
            </Link>
          ) : (
            <>
              <button
                type="button"
                onClick={() => handleOpenDetails(item)}
                aria-label={`Detalhes do pedido ${orderNumber}`}
              >
                Detalhes
              </button>
              <button
                type="button"
                onClick={() => void repeat({ trackingToken }, trackingToken)}
                disabled={repeatingToken !== null}
                aria-label={`${REPEAT_ORDER_LABEL}: pedido ${orderNumber}`}
              >
                {repeating ? REPEAT_ORDER_BUSY_LABEL : REPEAT_ORDER_LABEL}
              </button>
            </>
          )}
        </OrderHistoryCard>
      );
    }

    return (
      <li
        key={orderKey}
        className={cn('storefront-public-order-history-item', isActive && 'is-active')}
      >
        <div className="storefront-public-order-history-top">
          <span className={`storefront-public-order-history-icon is-${tone}`} aria-hidden="true">
            <StatusIcon />
          </span>
          <div className="storefront-public-order-history-title">
            <strong>Pedido #{item.tracking.orderNumber}</strong>
            <span className={`storefront-public-order-history-badge is-${tone}`}>
              {presentation.label}
            </span>
          </div>
          {item.tracking.totalCents ? (
            <strong className="storefront-public-order-history-total">
              {formatCurrency(item.tracking.totalCents)}
            </strong>
          ) : null}
        </div>

        {item.tracking.itemsSummary && (
          <p className="storefront-public-order-history-summary">{item.tracking.itemsSummary}</p>
        )}

        {estimateLabel && (
          <p className="storefront-public-order-history-estimate">
            <Clock3 aria-hidden="true" />
            {estimateLabel}
          </p>
        )}

        <div className="storefront-public-order-history-footer">
          <span>
            {formatOrderDate(item.record.createdAt)} ·{' '}
            {item.tracking.modality === 'DELIVERY' ? 'Entrega' : 'Retirada'}
          </span>
          <div className="storefront-public-order-history-actions">
            {isActive ? (
              <Link
                href={`/${storeSlug}/order/${item.record.trackingToken}`}
                className="storefront-public-order-history-link is-active"
                aria-label={`Acompanhar pedido ${item.tracking.orderNumber}`}
              >
                Acompanhar
              </Link>
            ) : (
              <>
                <button
                  type="button"
                  className="storefront-history-details"
                  onClick={() => handleOpenDetails(item)}
                  aria-label={`Ver detalhes do pedido ${item.tracking.orderNumber}`}
                >
                  Detalhes
                </button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    void repeat(
                      { trackingToken: item.record.trackingToken },
                      item.record.trackingToken,
                    )
                  }
                  disabled={repeatingToken !== null}
                  className="storefront-history-repeat min-h-11 shrink-0 gap-1 px-3 text-sm font-bold"
                  aria-label={`${REPEAT_ORDER_LABEL}: pedido ${item.tracking.orderNumber}`}
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  {repeatingToken === item.record.trackingToken
                    ? REPEAT_ORDER_BUSY_LABEL
                    : REPEAT_ORDER_LABEL}
                </Button>
              </>
            )}
          </div>
        </div>
      </li>
    );
  };

  return (
    <section
      className="storefront-public-order-history"
      aria-label="Pedidos lembrados neste aparelho"
      data-order-history-count={visibleItems.length}
    >
      {visibleItems.length === 0 && items.length === 0 && (
        <ul className="storefront-public-order-history-list">
          <li className="storefront-public-order-history-item is-loading" aria-busy="true">
            <span className="storefront-public-order-history-icon" aria-hidden="true">
              <RefreshCw />
            </span>
            <span>Atualizando pedidos…</span>
          </li>
        </ul>
      )}

      {activeItems.length > 0 && (
        <div className="storefront-public-order-history-group">
          <h2>Em andamento</h2>
          <ul className="storefront-public-order-history-list">{activeItems.map(renderItem)}</ul>
        </div>
      )}

      {previousItems.length > 0 && (
        <div className="storefront-public-order-history-group">
          <h2>{activeItems.length > 0 ? 'Anteriores' : 'Seus pedidos'}</h2>
          <ul className="storefront-public-order-history-list">{previousItems.map(renderItem)}</ul>
        </div>
      )}

      {visibleItems.length > 0 && (
        <div className="storefront-public-order-history-clear">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleClearHistory}
            aria-label="Limpar pedidos lembrados"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            <span className="text-xs font-medium">Limpar histórico deste aparelho</span>
          </Button>
        </div>
      )}

      <p className="sr-only" role="status" aria-live="polite">
        {statusMessage}
      </p>

      {repeatDialog}
      {selectedToken && (
        <OrderDetailsSheet
          open={sheetOpen}
          onOpenChange={setSheetOpen}
          trackingToken={selectedToken}
          storeId={storeId}
          storeSlug={storeSlug}
          initialSummary={selectedSummary}
        />
      )}
    </section>
  );
}
