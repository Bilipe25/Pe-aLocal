'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { usePathname, useRouter } from 'next/navigation';
import {
  createContext,
  useContext,
  useEffect,
  useEffectEvent,
  useState,
  type ReactNode,
} from 'react';

import { useOrderNotificationSound } from '@/hooks/use-order-notification-sound';
import { NOTIFICATIONS_CHANGED_EVENT } from '@/lib/pusher/channels';
import { isPusherConfigured } from '@/lib/pusher/client';
import { subscribeStoreChannel } from '@/lib/pusher/store-channel';

import {
  fetchNotificationSummary,
  markOrderOpened,
  OPEN_ORDER_EVENT,
  openNotificationById,
} from '../client';
import { useOrderRing } from '../use-order-ring';
import type { NewOrderHighlight, NotificationSummary } from '../types';
import { NewOrderCard } from './new-order-card';

const POLL_INTERVAL_MS = 60_000;
/** Aceitar um pedido gera vários sinais juntos: uma leitura só basta. */
const SIGNAL_DELAY_MS = 300;
const SIGNALS = [
  NOTIFICATIONS_CHANGED_EVENT,
  // Os avisos de pedido são gravados antes destes sinais, que já existiam.
  'new-order',
  'order-updated',
  'payment-updated',
  // Vale também para a volta da conexão: o que passou na queda é relido.
  'pusher:subscription_succeeded',
];
const NO_ORDERS: NewOrderHighlight[] = [];
const EMPTY: NotificationSummary = { unread: 0, pending: 0, news: 0, newOrders: [], banner: null };

interface NotificationsContextValue {
  storeId: string;
  timeZone: string;
  summary: NotificationSummary;
  /** Muda a cada chegada: reinicia a entrada animada do sininho. */
  arrival: number;
  refresh: () => Promise<void>;
  goTo: (href: string) => void;
  /** O som é um só para o painel inteiro; a Central mostra o botão dele. */
  sound: ReturnType<typeof useOrderNotificationSound>;
  /** Alguém tocou no pedido fora do sininho. */
  orderOpened: (orderId: string) => void;
}

const NotificationsContext = createContext<NotificationsContextValue | null>(null);

/** Nulo quando a central está desligada ou a pessoa não tem o sininho. */
export function useNotifications() {
  return useContext(NotificationsContext);
}

export function notificationKeys(storeId: string) {
  return ['notifications', storeId] as const;
}

/**
 * Guarda quais pedidos já estavam na tela. Os da primeira leitura não fazem a
 * entrada animada: ao recarregar, o sininho volta laranja, sem repetir o cartão.
 */
function useArrivals(newOrders: NewOrderHighlight[] | undefined) {
  const [seen, setSeen] = useState<ReadonlySet<string> | null>(null);
  const [cardIds, setCardIds] = useState<readonly string[]>([]);
  const [arrival, setArrival] = useState(0);

  if (newOrders) {
    const fresh = seen ? newOrders.filter((order) => !seen.has(order.orderId)) : [];
    if (!seen || fresh.length > 0) {
      setSeen(new Set([...(seen ?? []), ...newOrders.map((order) => order.orderId)]));
    }
    if (fresh.length > 0) {
      const showing = newOrders.some((order) => cardIds.includes(order.orderId));
      setCardIds([...(showing ? cardIds : []), ...fresh.map((order) => order.orderId)]);
      // Vários em poucos segundos: o cartão soma, e o balanço não recomeça.
      if (!showing) setArrival(arrival + 1);
    }
  }

  return {
    arrival,
    // Aberto em outro aparelho: sai do cartão também.
    card: (newOrders ?? []).filter((order) => cardIds.includes(order.orderId)),
    dismiss: () => setCardIds([]),
  };
}

export function NotificationsProvider({
  storeId,
  timeZone,
  authorizationScope,
  children,
}: {
  storeId: string;
  timeZone: string;
  authorizationScope: string;
  children: ReactNode;
}) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const pathname = usePathname();
  const { data } = useQuery({
    queryKey: [...notificationKeys(storeId), 'summary'],
    queryFn: () => fetchNotificationSummary(storeId),
    // O tempo real só apressa: sem ele, a busca periódica dá conta.
    refetchInterval: POLL_INTERVAL_MS,
    // A aba do painel costuma ficar atrás de outra: ela também precisa tocar.
    refetchIntervalInBackground: true,
    staleTime: 0,
    retry: 1,
  });
  const { arrival, card, dismiss } = useArrivals(data?.newOrders);
  // A mesma chave de sempre: quem já tinha ligado o som na Central continua com ele.
  const sound = useOrderNotificationSound(`${authorizationScope}:${storeId}`);
  useOrderRing(storeId, data?.newOrders ?? NO_ORDERS, sound);

  const refresh = () => queryClient.invalidateQueries({ queryKey: notificationKeys(storeId) });
  const onChanged = useEffectEvent(() => void refresh());

  useEffect(() => {
    if (!isPusherConfigured()) return;
    const { channel, release } = subscribeStoreChannel(storeId);
    let timeout: number | null = null;
    const reload = () => {
      if (timeout !== null) return;
      timeout = window.setTimeout(() => {
        timeout = null;
        onChanged();
      }, SIGNAL_DELAY_MS);
    };
    for (const signal of SIGNALS) channel.bind(signal, reload);
    return () => {
      if (timeout !== null) window.clearTimeout(timeout);
      for (const signal of SIGNALS) channel.unbind(signal, reload);
      release();
    };
  }, [storeId]);

  function goTo(href: string) {
    const orderId = new URL(href, window.location.origin).searchParams.get('order');
    if (orderId && pathname === '/dashboard/orders') {
      window.dispatchEvent(new CustomEvent(OPEN_ORDER_EVENT, { detail: orderId }));
      return;
    }
    router.push(href);
  }

  function orderOpened(orderId: string) {
    // Sem internet, o destaque para na próxima leitura.
    void markOrderOpened(storeId, orderId)
      .catch(() => undefined)
      .then(refresh);
  }

  async function viewCard() {
    const [order] = card;
    if (!order) return;
    const single = card.length === 1;
    dismiss();
    if (!single) {
      goTo('/dashboard/orders');
      return;
    }
    goTo(`/dashboard/orders?order=${order.orderId}`);
    // Sem internet, o pedido abre mesmo assim; o destaque para na próxima leitura.
    await openNotificationById(storeId, order.notificationId).catch(() => undefined);
    await refresh();
  }

  return (
    <NotificationsContext
      value={{
        storeId,
        timeZone,
        summary: data ?? EMPTY,
        arrival,
        refresh,
        goTo,
        sound,
        orderOpened,
      }}
    >
      {children}
      <p className="sr-only" role="status">
        {card.length > 0 ? 'Pedido novo' : ''}
      </p>
      {card.length > 0 ? (
        <NewOrderCard orders={card} onDismiss={dismiss} onView={() => void viewCard()} />
      ) : null}
    </NotificationsContext>
  );
}
