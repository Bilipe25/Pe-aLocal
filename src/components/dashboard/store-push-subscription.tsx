'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { sha256Hex } from '@/lib/web-push/base64url';
import { isPushSupported, subscribeDevice } from '@/lib/web-push/device';
import {
  applyMerchantBadge,
  MERCHANT_PUSH_ACTIVE_STORAGE_KEY,
} from '@/lib/web-push/merchant-badge';

type State =
  | 'unsupported'
  | 'permission-default'
  | 'permission-denied'
  | 'subscribing'
  | 'enabled'
  | 'disabling'
  | 'testing'
  | 'error'
  | 'blocked';

interface StorePushSubscriptionController {
  state: State;
  /** `false` até a primeira conferência do aparelho terminar. */
  checked: boolean;
  message: string | null;
  enable: () => Promise<void>;
  disable: () => Promise<void>;
  test: () => Promise<void>;
}

const StorePushSubscriptionContext = createContext<StorePushSubscriptionController | null>(null);

/** Nulo quando o push do lojista está desligado ou a pessoa não vê pedidos. */
export function useStorePushSubscription() {
  return useContext(StorePushSubscriptionContext);
}

export const MERCHANT_PUSH_RECONCILE_EVENT = 'pedidolocal:merchant-push-reconcile';

async function currentSubscription() {
  const registration = await navigator.serviceWorker.ready;
  return registration.pushManager.getSubscription();
}

async function hashFor(subscription: PushSubscription) {
  return sha256Hex(subscription.endpoint);
}

function rememberMerchantPush(active: boolean) {
  try {
    if (active) window.localStorage?.setItem?.(MERCHANT_PUSH_ACTIVE_STORAGE_KEY, '1');
    else window.localStorage?.removeItem?.(MERCHANT_PUSH_ACTIVE_STORAGE_KEY);
  } catch {
    // O servidor continua sendo a fonte da verdade quando storage local está indisponível.
  }
}

async function responseError(response: Response, fallback: string) {
  try {
    const data = (await response.json()) as { message?: unknown };
    return typeof data.message === 'string' && data.message.trim() ? data.message : fallback;
  } catch {
    return fallback;
  }
}

export function requestMerchantPushReconciliation() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(MERCHANT_PUSH_RECONCILE_EVENT));
}

export function StorePushSubscriptionProvider({
  publicVapidKey,
  children,
}: {
  publicVapidKey: string;
  children: ReactNode;
}) {
  const [state, setState] = useState<State>('permission-default');
  const [checked, setChecked] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const operationInProgressRef = useRef(false);
  const reconcileGenerationRef = useRef(0);
  const reconcileInFlightRef = useRef<Promise<void> | null>(null);

  const reconcile = useCallback(() => {
    if (operationInProgressRef.current) return Promise.resolve();
    if (reconcileInFlightRef.current) return reconcileInFlightRef.current;

    const generation = ++reconcileGenerationRef.current;
    const isCurrent = () =>
      generation === reconcileGenerationRef.current && !operationInProgressRef.current;
    const task = (async () => {
      if (!publicVapidKey || !isPushSupported()) {
        if (isCurrent()) setState('unsupported');
        return;
      }
      if (Notification.permission === 'denied') {
        if (isCurrent()) setState('permission-denied');
        return;
      }
      try {
        const subscription = await currentSubscription();
        if (!isCurrent()) return;
        if (!subscription) {
          setState('permission-default');
          return;
        }
        const hash = await hashFor(subscription);
        const response = await fetch(`/dashboard/api/push-subscription?endpointHash=${hash}`, {
          credentials: 'same-origin',
          cache: 'no-store',
        });
        if (!isCurrent()) return;
        if (response.status === 404) {
          rememberMerchantPush(false);
          setState('blocked');
          return;
        }
        if (!response.ok) {
          throw new Error(
            await responseError(response, 'Não foi possível verificar os alertas agora.'),
          );
        }
        const data = (await response.json()) as { enabled?: boolean; badgeCount?: number };
        if (!isCurrent()) return;
        if (data.enabled) {
          rememberMerchantPush(true);
          setState('enabled');
        } else {
          if (!data.badgeCount) rememberMerchantPush(false);
          setState('permission-default');
        }
        setMessage(null);
        await applyMerchantBadge(data.badgeCount ?? 0);
      } catch (error) {
        if (!isCurrent()) return;
        setState('error');
        setMessage(
          error instanceof Error ? error.message : 'Não foi possível verificar os alertas agora.',
        );
      }
    })();
    const trackedTask = task.finally(() => {
      if (reconcileInFlightRef.current === trackedTask) {
        reconcileInFlightRef.current = null;
      }
    });
    reconcileInFlightRef.current = trackedTask;
    return trackedTask;
  }, [publicVapidKey]);

  useEffect(() => {
    const done = () => setChecked(true);
    const timer = window.setTimeout(() => void reconcile().then(done), 0);
    // Sem a parte que roda em segundo plano, a conferência não termina: mostra "Ativar".
    const giveUp = window.setTimeout(done, 5_000);
    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(giveUp);
    };
  }, [reconcile]);

  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'visible') void reconcile();
    };
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    window.addEventListener(MERCHANT_PUSH_RECONCILE_EVENT, refresh);
    return () => {
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
      window.removeEventListener(MERCHANT_PUSH_RECONCILE_EVENT, refresh);
    };
  }, [reconcile]);

  const enable = useCallback(async () => {
    if (!isPushSupported()) return;
    operationInProgressRef.current = true;
    reconcileGenerationRef.current += 1;
    setMessage(null);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        setState(permission === 'denied' ? 'permission-denied' : 'permission-default');
        return;
      }
      setState('subscribing');
      const subscription = await subscribeDevice(publicVapidKey);
      const response = await fetch('/dashboard/api/push-subscription', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(subscription.toJSON()),
      });
      if (!response.ok) {
        throw new Error(await responseError(response, 'Não foi possível ativar os alertas.'));
      }
      rememberMerchantPush(true);
      setState('enabled');
      setMessage('Alertas ativados com sucesso neste dispositivo.');
    } catch (error) {
      setState('error');
      setMessage(
        error instanceof Error
          ? error.message
          : 'Não foi possível ativar os alertas. Tente novamente.',
      );
    } finally {
      operationInProgressRef.current = false;
    }
  }, [publicVapidKey]);

  const disable = useCallback(async () => {
    operationInProgressRef.current = true;
    reconcileGenerationRef.current += 1;
    setState('disabling');
    setMessage(null);
    try {
      const subscription = await currentSubscription();
      if (subscription) {
        const response = await fetch('/dashboard/api/push-subscription', {
          method: 'DELETE',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ endpointHash: await hashFor(subscription) }),
        });
        if (!response.ok) {
          throw new Error(await responseError(response, 'Não foi possível desativar os alertas.'));
        }
        const data = (await response.json()) as { remaining?: number };
        if (!data.remaining) {
          rememberMerchantPush(false);
          await applyMerchantBadge(0);
        }
      }
      setState('permission-default');
      setMessage('Alertas desativados para esta loja.');
    } catch (error) {
      setState('enabled');
      setMessage(
        error instanceof Error ? error.message : 'Não foi possível desativar os alertas agora.',
      );
    } finally {
      operationInProgressRef.current = false;
    }
  }, []);

  const test = useCallback(async () => {
    operationInProgressRef.current = true;
    reconcileGenerationRef.current += 1;
    setState('testing');
    setMessage(null);
    try {
      const subscription = await currentSubscription();
      if (!subscription) throw new Error('Ative os alertas antes de realizar o teste.');
      const response = await fetch('/dashboard/api/push-subscription/test', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ endpointHash: await hashFor(subscription) }),
      });
      if (!response.ok) {
        throw new Error(await responseError(response, 'O teste não pôde ser enviado.'));
      }
      setState('enabled');
      setMessage('Notificação de teste enviada para este dispositivo.');
    } catch (error) {
      setState('enabled');
      setMessage(
        error instanceof Error
          ? error.message
          : 'O teste não pôde ser enviado. Verifique a permissão do navegador.',
      );
    } finally {
      operationInProgressRef.current = false;
    }
  }, []);

  const value = useMemo(
    () => ({ state, checked, message, enable, disable, test }),
    [checked, disable, enable, message, state, test],
  );

  return (
    <StorePushSubscriptionContext.Provider value={value}>
      {children}
    </StorePushSubscriptionContext.Provider>
  );
}
