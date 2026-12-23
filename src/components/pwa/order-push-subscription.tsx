'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, BellOff, CircleCheck, LoaderCircle } from 'lucide-react';
import type { OrderModality, OrderStatus } from '@prisma/client';

import { Button } from '@/components/ui/button';
import { base64UrlToUint8Array, sha256Hex } from '@/lib/web-push/base64url';
import { MERCHANT_PUSH_ACTIVE_STORAGE_KEY } from '@/lib/web-push/merchant-badge';

type PushState =
  | 'checking'
  | 'unsupported'
  | 'idle'
  | 'requesting'
  | 'subscribing'
  | 'enabled'
  | 'disabling'
  | 'denied'
  | 'error';

function apiUrl(publicToken: string, storeSlug: string, endpointHash?: string) {
  const query = new URLSearchParams({ storeSlug });
  if (endpointHash) query.set('endpointHash', endpointHash);
  return `/api/orders/track/${encodeURIComponent(publicToken)}/push-subscription?${query}`;
}

function isSupported() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

async function currentSubscription() {
  const registration = await navigator.serviceWorker.ready;
  return registration.pushManager.getSubscription();
}

async function endpointHash(subscription: PushSubscription) {
  return sha256Hex(subscription.endpoint);
}

const PUSH_CHANGED_EVENT = 'order-push-changed';

interface OrderPushTarget {
  publicToken: string;
  storeSlug: string;
  publicVapidKey?: string | null;
}

function useOrderPush({ publicToken, storeSlug, publicVapidKey }: OrderPushTarget) {
  const [state, setState] = useState<PushState>('checking');
  const sourceRef = useRef({});
  const [message, setMessage] = useState<string | null>(null);

  const reconcile = useCallback(async () => {
    if (!publicVapidKey || !isSupported()) {
      setState('unsupported');
      return;
    }
    if (Notification.permission === 'denied') {
      setState('denied');
      return;
    }
    try {
      const subscription = await currentSubscription();
      if (!subscription) {
        setState('idle');
        return;
      }
      const hash = await endpointHash(subscription);
      const response = await fetch(apiUrl(publicToken, storeSlug, hash), {
        cache: 'no-store',
        credentials: 'same-origin',
      });
      const result = (await response.json()) as { enabled?: boolean };
      setState(response.ok && result.enabled ? 'enabled' : 'idle');
    } catch {
      setState('error');
      setMessage('Não foi possível verificar as notificações agora.');
    }
  }, [publicToken, publicVapidKey, storeSlug]);

  useEffect(() => {
    const timer = window.setTimeout(() => void reconcile(), 0);
    return () => window.clearTimeout(timer);
  }, [reconcile]);

  // A confirmação do pedido abre por cima do acompanhamento: ligar em um atualiza o outro.
  useEffect(() => {
    const handle = (event: Event) => {
      if (event instanceof CustomEvent && event.detail !== sourceRef.current) void reconcile();
    };
    window.addEventListener(PUSH_CHANGED_EVENT, handle);
    return () => window.removeEventListener(PUSH_CHANGED_EVENT, handle);
  }, [reconcile]);

  useEffect(() => {
    const merchantPushIsActive = () => {
      try {
        return window.localStorage?.getItem?.(MERCHANT_PUSH_ACTIVE_STORAGE_KEY) === '1';
      } catch {
        return false;
      }
    };
    const clearBadge = () => {
      if (document.visibilityState === 'visible' && !merchantPushIsActive()) {
        void navigator.clearAppBadge?.().catch(() => undefined);
      }
    };
    clearBadge();
    document.addEventListener('visibilitychange', clearBadge);
    window.addEventListener('focus', clearBadge);
    return () => {
      document.removeEventListener('visibilitychange', clearBadge);
      window.removeEventListener('focus', clearBadge);
    };
  }, []);

  async function enable() {
    if (!publicVapidKey || !isSupported()) return;
    setMessage(null);
    try {
      setState('requesting');
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        setState(permission === 'denied' ? 'denied' : 'idle');
        return;
      }
      setState('subscribing');
      const registration = await navigator.serviceWorker.ready;
      const subscription =
        (await registration.pushManager.getSubscription()) ??
        (await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: base64UrlToUint8Array(publicVapidKey),
        }));
      const response = await fetch(apiUrl(publicToken, storeSlug), {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(subscription.toJSON()),
      });
      if (!response.ok) throw new Error('subscription');
      setState('enabled');
      window.dispatchEvent(new CustomEvent(PUSH_CHANGED_EVENT, { detail: sourceRef.current }));
    } catch {
      setState('error');
      setMessage('Não foi possível ativar as notificações. Tente novamente.');
    }
  }

  async function disable() {
    setMessage(null);
    setState('disabling');
    try {
      const subscription = await currentSubscription();
      if (subscription) {
        const hash = await endpointHash(subscription);
        const response = await fetch(apiUrl(publicToken, storeSlug), {
          method: 'DELETE',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ endpointHash: hash }),
        });
        if (!response.ok) throw new Error('disable');
      }
      setState('idle');
    } catch {
      setState('error');
      setMessage('Não foi possível desativar as notificações agora.');
    }
  }

  const busy = state === 'requesting' || state === 'subscribing' || state === 'disabling';
  return { state, message, busy, enable, disable };
}

const inviteText: Record<OrderModality, string> = {
  DELIVERY: 'Saiba quando o pedido sair',
  PICKUP: 'Saiba quando ficar pronto',
  DINE_IN: 'Saiba quando ficar pronto',
};

/**
 * Convite curto da tela de pedido enviado. Só aparece onde o aviso funciona de verdade:
 * no iPhone fora do app instalado, ou com os avisos bloqueados, a linha não existe.
 */
export function OrderPushInvite({
  modality,
  ...target
}: OrderPushTarget & { modality: OrderModality }) {
  const { state, message, busy, enable } = useOrderPush(target);
  // Falha ao só consultar não vira aviso: o convite continua valendo.
  const [tried, setTried] = useState(false);
  if (state === 'checking' || state === 'unsupported' || state === 'denied') return null;

  const enabled = state === 'enabled';
  return (
    <div className="storefront-sent-push" data-enabled={enabled || undefined} aria-live="polite">
      {enabled ? <CircleCheck aria-hidden="true" /> : <Bell aria-hidden="true" />}
      <p>
        {enabled ? 'Pronto, avisaremos neste aparelho' : (tried && message) || inviteText[modality]}
      </p>
      {!enabled && (
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setTried(true);
            void enable();
          }}
        >
          {busy ? 'Aguarde…' : 'Ativar'}
        </button>
      )}
    </div>
  );
}

export function OrderPushSubscription({
  status,
  ...target
}: OrderPushTarget & { status: OrderStatus }) {
  const { state, message, busy, enable, disable } = useOrderPush(target);
  if (state === 'unsupported' || status === 'DELIVERED' || status === 'CANCELLED') return null;

  return (
    <div className="storefront-order-push" aria-live="polite">
      {state === 'enabled' ? <Bell aria-hidden="true" /> : <BellOff aria-hidden="true" />}
      <div>
        <p>
          {state === 'enabled'
            ? 'Você será avisado neste aparelho quando o pedido mudar.'
            : state === 'denied'
              ? 'Os avisos estão bloqueados nas configurações do navegador.'
              : 'Avisar neste aparelho quando o pedido mudar'}
        </p>
        {message && <p role="status">{message}</p>}
      </div>
      {state !== 'denied' && (
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          onClick={() => void (state === 'enabled' ? disable() : enable())}
        >
          {busy && <LoaderCircle className="animate-spin" aria-hidden="true" />}
          {state === 'enabled' ? 'Desativar' : busy ? 'Aguarde…' : 'Ativar'}
        </Button>
      )}
    </div>
  );
}
