'use client';

import { ShoppingBag, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';

import { CompactOrderCard, FeaturedOrderCard } from '@/components/storefront/order-history-card';
import { OrderDetailsSheet } from '@/components/storefront/order-details-sheet';
import { OrderPixCard } from '@/components/storefront/order-pix-card';
import { useOptionalStorefrontClientState } from '@/components/storefront/storefront-client-state-provider';
import {
  StorefrontFeaturedOrderLoading,
  StorefrontOrdersContentLoading,
} from '@/components/storefront/storefront-tab-loading';
import {
  REPEAT_ORDER_BUSY_LABEL,
  REPEAT_ORDER_LABEL,
  useRepeatOrder,
} from '@/components/storefront/use-repeat-order';
import { Button } from '@/components/ui/button';
import { isOpenOrder } from '@/features/storefront/order-summary';
import { useOrderChannel, useRefreshWhileVisible } from '@/hooks/use-orders-live-updates';
import { storeWhatsappUrl } from '@/lib/storefront/whatsapp';
import {
  subscribeToPublicOrderHistoryStorage,
  usePublicOrderHistoryStore,
  type PublicOrderHistoryRecord,
} from '@/stores/public-order-history-store';
import { usePublicOrderTrackingStore } from '@/stores/public-order-tracking-store';
import type { CustomerOrderSummaryDTO } from '@/types/order-tracking';

const PIX_REFRESH_MS = 15_000;
const OPEN_ORDER_REFRESH_MS = 30_000;
/** Pedido feito há menos tempo que isto deve estar em andamento: o esqueleto já nasce assim. */
const LIKELY_OPEN_MS = 3 * 60 * 60_000;

interface LoadedOrder {
  record: PublicOrderHistoryRecord;
  order: CustomerOrderSummaryDTO;
}

export function EmptyOrders({ storeSlug }: { storeSlug: string }) {
  return (
    <section className="storefront-public-order-history is-empty">
      <div className="storefront-public-order-history-empty">
        <span className="storefront-public-order-history-empty-icon" aria-hidden="true">
          <ShoppingBag />
        </span>
        <h2>Nenhum pedido por aqui ainda</h2>
        <p>Quando você pedir, dá para acompanhar tudo nesta aba.</p>
        <Link
          href={`/${storeSlug}`}
          className="storefront-primary-action storefront-public-order-history-cta"
        >
          Ver cardápio
        </Link>
      </div>
    </section>
  );
}

function contactUrl(
  contact: { whatsapp: string | null; phone: string | null; storeName: string },
  orderNumber: number,
) {
  const message = `Olá! Fiz o pedido #${orderNumber} na ${contact.storeName} e queria saber como está.`;
  const phone = contact.phone?.replace(/[^\d+]/g, '');
  return storeWhatsappUrl(contact.whatsapp, message) ?? (phone ? `tel:${phone}` : null);
}

export function PublicOrderHistory({
  storeId,
  storeSlug,
  storeName,
  timeZone,
  whatsapp = null,
  phone = null,
  emptyHandledElsewhere = false,
}: {
  storeId: string;
  storeSlug: string;
  storeName: string;
  timeZone: string;
  whatsapp?: string | null;
  phone?: string | null;
  /** Com conta aberta, só o servidor sabe se não há mesmo nenhum pedido. */
  emptyHandledElsewhere?: boolean;
}) {
  const shellState = useOptionalStorefrontClientState();
  const shellManagesStore = shellState?.storeId === storeId && shellState.storeSlug === storeSlug;
  const hydrated = shellManagesStore ? shellState.hydrated : true;
  const records = usePublicOrderHistoryStore((state) => state.orders);
  const setStore = usePublicOrderHistoryStore((state) => state.setStore);
  const removeOrder = usePublicOrderHistoryStore((state) => state.removeOrder);
  const clearOrders = usePublicOrderHistoryStore((state) => state.clearOrders);
  const rememberOrder = usePublicOrderHistoryStore((state) => state.rememberOrder);
  const byToken = usePublicOrderTrackingStore((state) => state.byToken);
  const receivedAt = usePublicOrderTrackingStore((state) => state.receivedAt);
  const failed = usePublicOrderTrackingStore((state) => state.failed);
  const load = usePublicOrderTrackingStore((state) => state.load);
  const [statusMessage, setStatusMessage] = useState('');
  const [details, setDetails] = useState<LoadedOrder | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  // Hora em que a tela abriu: só decide o formato do esqueleto.
  const [openedAt] = useState(() => Date.now());
  const { repeat, busyKey, dialog } = useRepeatOrder({ storeId, storeSlug });

  const refresh = useCallback(() => {
    void load(records, storeSlug).then((missing) => missing.forEach(removeOrder));
  }, [load, records, removeOrder, storeSlug]);

  useEffect(() => {
    if (shellManagesStore) return;
    setStore(storeId, storeSlug);
    return subscribeToPublicOrderHistoryStorage(storeId, storeSlug);
  }, [setStore, shellManagesStore, storeId, storeSlug]);

  useEffect(refresh, [refresh]);

  const loaded: LoadedOrder[] = records.flatMap((record) => {
    const order = byToken[record.trackingToken];
    return order ? [{ record, order }] : [];
  });
  const pix = loaded.filter(({ order }) => order.status === 'AWAITING_PAYMENT');
  const open = loaded.filter(
    ({ order }) => isOpenOrder(order) && order.status !== 'AWAITING_PAYMENT',
  );
  const stale = open.filter(({ order }) => order.delay === 'STALE');
  const [featured, ...otherOpen] = open.filter(({ order }) => order.delay !== 'STALE');
  const previous = loaded.filter(({ order }) => !isOpenOrder(order));

  useRefreshWhileVisible(
    refresh,
    pix.length > 0 ? PIX_REFRESH_MS : open.length > 0 ? OPEN_ORDER_REFRESH_MS : null,
  );
  const live = pix[0] ?? featured ?? null;
  useOrderChannel({
    trackingToken: live?.record.trackingToken ?? null,
    storeSlug,
    channelName: live?.order.channelName ?? null,
    onChange: refresh,
  });

  const clearHistory = () => {
    const snapshot = [...records];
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

  const announcement = (
    <p className="sr-only" role="status" aria-live="polite">
      {statusMessage}
    </p>
  );

  if (hydrated && records.length === 0) {
    return (
      <>
        {!emptyHandledElsewhere && <EmptyOrders storeSlug={storeSlug} />}
        {announcement}
      </>
    );
  }

  const waiting = !failed && loaded.length < records.length;
  if (!hydrated || (waiting && loaded.length === 0)) {
    const newest = records[0];
    const likelyOpen = !newest || openedAt - Date.parse(newest.createdAt) < LIKELY_OPEN_MS;
    return (
      <StorefrontOrdersContentLoading
        standalone
        featured={likelyOpen}
        compact={newest ? records.length - (likelyOpen ? 1 : 0) : 2}
      />
    );
  }

  const orderHref = (record: PublicOrderHistoryRecord) =>
    `/${storeSlug}/order/${record.trackingToken}`;
  const cardProps = ({ record, order }: LoadedOrder) => ({
    order,
    createdAt: order.createdAt ?? record.createdAt,
    timeZone,
  });
  const openCompact = (item: LoadedOrder, label: string) => (
    <CompactOrderCard
      key={item.record.trackingToken}
      {...cardProps(item)}
      showStatus
      open={{ href: orderHref(item.record) }}
      action={
        <Link
          href={orderHref(item.record)}
          className="storefront-order-pill"
          aria-label={`${label} ${item.order.orderNumber}`}
        >
          {label === 'Ver pedido' ? label : 'Acompanhar'}
        </Link>
      }
    />
  );

  return (
    <section
      className="storefront-public-order-history"
      aria-label="Pedidos lembrados neste aparelho"
      data-order-history-count={loaded.length}
    >
      {failed && (
        <div className="storefront-orders-failed" role="alert">
          <p>
            {loaded.length > 0
              ? 'Não foi possível atualizar agora.'
              : 'Não foi possível carregar seus pedidos. Verifique sua conexão.'}
          </p>
          <button type="button" onClick={refresh}>
            Tentar novamente
          </button>
        </div>
      )}

      {pix.length > 0 && (
        <ul className="storefront-public-order-history-list">
          {pix.map(({ record, order }) => (
            <OrderPixCard
              key={record.trackingToken}
              order={order}
              href={orderHref(record)}
              receivedAt={receivedAt}
              onExpire={refresh}
              repeating={busyKey === record.trackingToken ? REPEAT_ORDER_BUSY_LABEL : null}
              repeatDisabled={busyKey !== null}
              onRepeat={() =>
                void repeat({ trackingToken: record.trackingToken }, record.trackingToken)
              }
            />
          ))}
        </ul>
      )}

      {(featured || waiting) && (
        <div className="storefront-public-order-history-group">
          <h2>Em andamento</h2>
          {waiting && <StorefrontFeaturedOrderLoading />}
          <ul className="storefront-public-order-history-list">
            {featured && (
              <FeaturedOrderCard
                {...cardProps(featured)}
                href={orderHref(featured.record)}
                contactUrl={contactUrl({ whatsapp, phone, storeName }, featured.order.orderNumber)}
              />
            )}
            {otherOpen.map((item) => openCompact(item, 'Acompanhar pedido'))}
          </ul>
        </div>
      )}

      {stale.length > 0 && (
        <div className="storefront-public-order-history-group">
          <h2>Sem atualização da loja</h2>
          <ul className="storefront-public-order-history-list">
            {stale.map((item) => openCompact(item, 'Ver pedido'))}
          </ul>
        </div>
      )}

      {previous.length > 0 && (
        <div className="storefront-public-order-history-group">
          <h2>Pedidos anteriores</h2>
          <ul className="storefront-public-order-history-list">
            {previous.map((item) => {
              const { trackingToken } = item.record;
              return (
                <CompactOrderCard
                  key={trackingToken}
                  {...cardProps(item)}
                  open={{
                    onClick: () => {
                      setDetails(item);
                      setDetailsOpen(true);
                    },
                  }}
                  action={
                    <button
                      type="button"
                      className="storefront-order-pill"
                      onClick={() => void repeat({ trackingToken }, trackingToken)}
                      disabled={busyKey !== null}
                      aria-label={`${REPEAT_ORDER_LABEL}: pedido ${item.order.orderNumber}`}
                    >
                      {busyKey === trackingToken ? 'Montando…' : REPEAT_ORDER_LABEL}
                    </button>
                  }
                />
              );
            })}
          </ul>
        </div>
      )}

      <div className="storefront-public-order-history-clear">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={clearHistory}
          aria-label="Limpar pedidos lembrados"
        >
          <Trash2 className="h-4 w-4" aria-hidden="true" />
          <span className="text-xs font-medium">Limpar histórico deste aparelho</span>
        </Button>
      </div>

      {announcement}
      {dialog}
      {details && (
        <OrderDetailsSheet
          open={detailsOpen}
          onOpenChange={setDetailsOpen}
          trackingToken={details.record.trackingToken}
          storeId={storeId}
          storeSlug={storeSlug}
          initialSummary={{
            orderNumber: details.order.orderNumber,
            itemsSummary: details.order.itemsSummary,
            totalCents: details.order.totalCents,
            status: details.order.status,
          }}
        />
      )}
    </section>
  );
}
