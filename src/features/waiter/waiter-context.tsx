'use client';

import { useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  use,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { toast } from 'sonner';

import type {
  WaiterAction,
  WaiterActionInput,
  WaiterActionResult,
} from '@/app/(dashboard)/dashboard/api/waiter/route';
import { tableTitle } from '@/domain/waiter-table';

import { callWaiter, WaiterOfflineError } from './client';
import {
  createDeviceOrders,
  flushQueue,
  type DeviceOrders,
  type DeviceOrdersStore,
} from './device-orders';

const RESEND_EVERY_MS = 8_000;
const NOTHING_SAVED: DeviceOrders = { drafts: {}, queue: [] };

type ActionData<K extends WaiterAction> = Extract<WaiterActionResult<K>, { success: true }>['data'];

export const waiterKeys = {
  store: (storeId: string) => ['waiter', storeId] as const,
  snapshot: (storeId: string) => ['waiter', storeId, 'snapshot'] as const,
  session: (storeId: string, sessionId: string) =>
    ['waiter', storeId, 'session', sessionId] as const,
  shift: (storeId: string) => ['waiter', storeId, 'shift'] as const,
  /** Fora de `store`: um aviso de pedido não precisa baixar o cardápio de novo. */
  menu: (storeId: string) => ['waiter-menu', storeId] as const,
};

interface WaiterContextValue {
  storeId: string;
  device: DeviceOrdersStore;
  /** Faz a ação, mostra o erro se houver e atualiza as telas. Nulo = não deu certo. */
  run: <K extends WaiterAction>(
    action: K,
    input: WaiterActionInput<K>,
  ) => Promise<ActionData<K> | null>;
  /** Tenta mandar agora tudo o que está esperando neste aparelho. */
  flush: () => Promise<void>;
  refresh: () => void;
}

const WaiterContext = createContext<WaiterContextValue | null>(null);

export function useWaiter() {
  const value = use(WaiterContext);
  if (!value) throw new Error('useWaiter precisa do WaiterProvider.');
  return value;
}

export function useDeviceOrders() {
  const { device } = useWaiter();
  return useSyncExternalStore(device.subscribe, device.read, () => NOTHING_SAVED);
}

export function useOnline() {
  return useSyncExternalStore(
    (onChange) => {
      window.addEventListener('online', onChange);
      window.addEventListener('offline', onChange);
      return () => {
        window.removeEventListener('online', onChange);
        window.removeEventListener('offline', onChange);
      };
    },
    () => navigator.onLine,
    () => true,
  );
}

export function WaiterProvider({
  storeId,
  userId,
  children,
}: {
  storeId: string;
  userId: string;
  children: ReactNode;
}) {
  const queryClient = useQueryClient();
  const flushing = useRef<Promise<void> | null>(null);

  const value = useMemo<WaiterContextValue>(() => {
    const device = createDeviceOrders(
      `pedidolocal:waiter:v1:${storeId}:${userId}`,
      () => window.localStorage,
    );
    const refresh = () =>
      void queryClient.invalidateQueries({ queryKey: waiterKeys.store(storeId) });

    const flushOnce = () =>
      flushQueue(
        device,
        (order) =>
          callWaiter(storeId, 'send', {
            sessionId: order.sessionId,
            idempotencyKey: order.id,
            notes: order.notes,
            items: order.lines.map((line) => ({
              kind: 'PRODUCT',
              lineId: line.lineId,
              productId: line.productId,
              quantity: line.quantity,
              notes: line.notes,
              optionIds: line.optionIds,
            })),
          }),
        (order, sent) => {
          toast.success(
            `${tableTitle(order.tableLabel)}: pedido #${sent.orderNumber} enviado para a cozinha.`,
          );
          refresh();
        },
      );

    return {
      storeId,
      device,
      refresh,
      async flush() {
        // Uma fila por vez; quem chega no meio espera e confere se sobrou algo.
        while (flushing.current) await flushing.current;
        flushing.current = flushOnce();
        try {
          await flushing.current;
        } finally {
          flushing.current = null;
        }
      },
      async run(action, input) {
        try {
          const result = await callWaiter(storeId, action, input);
          if (result.success) return result.data as never;
          toast.error(result.error.message);
          return null;
        } catch (error) {
          toast.error(
            error instanceof WaiterOfflineError
              ? 'Sem conexão. Confira a internet e tente de novo.'
              : 'Não deu certo. Tente de novo.',
          );
          return null;
        } finally {
          refresh();
        }
      },
    };
  }, [queryClient, storeId, userId]);

  const resend = useEffectEvent(() => {
    if (value.device.read().queue.some((order) => order.status === 'WAITING')) void value.flush();
  });
  useEffect(() => {
    const onWake = () => resend();
    onWake();
    const timer = window.setInterval(onWake, RESEND_EVERY_MS);
    window.addEventListener('online', onWake);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('online', onWake);
    };
  }, []);

  return <WaiterContext value={value}>{children}</WaiterContext>;
}
