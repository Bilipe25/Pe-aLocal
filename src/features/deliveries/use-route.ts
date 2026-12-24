'use client';
import { useEffect, useState, useRef, useEffectEvent } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { getPusherClient, isPusherConfigured } from '@/lib/pusher/client';
import { privateTeamAccessChannel, COURIER_DELIVERIES_CHANGED_EVENT } from '@/lib/pusher/channels';
import { useOrderNotificationSound } from '@/hooks/use-order-notification-sound';
import type { CourierView } from '@/server/services/courier-view';
import { readCourier, runCourier } from './actions';
import type { Command } from './commands';
import { prefix, readQueue, drain, saveRoute, type Waiting } from './device';
export function useRoute(initial: CourierView, tenantId: string, userId: string) {
  const router = useRouter();
  const [view, setView] = useState(initial);
  const [waiting, setWaiting] = useState<Waiting[]>([]);
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(initial.serverNow);
  const clockOffset = useRef(0);
  const lock = useRef(false);
  const syncAgain = useRef(false);
  const seq = useRef(0);
  const data = useRef(initial);
  const storeId = initial.storeId;
  const key = prefix + tenantId + ':' + userId + ':' + storeId;
  const queue = key + ':queue';
  const sound = useOrderNotificationSound(key, { warnWhenBlocked: true });
  async function refresh() {
    const n = ++seq.current;
    try {
      const r = await readCourier(storeId);
      if (n !== seq.current) return;
      setOffline(false);
      if (!r.success) {
        setError(r.error.message);
        if (
          ['AUTHENTICATION_ERROR', 'AUTHORIZATION_ERROR', 'TENANT_ACCESS_ERROR'].includes(
            r.error.code,
          ) ||
          r.error.message.includes('Sem acesso') ||
          r.error.message.includes('não está mais disponível')
        ) {
          localStorage.removeItem(key);
          setView({ ...initial, route: [], ready: [], kitchen: [], shift: null });
          router.refresh();
        }
        return;
      }
      clockOffset.current = (r.data.serverNow ?? Date.now()) - Date.now();
      const v = r.data,
        old = data.current;
      const added =
        v.ready.some((a) => !old.ready.some((o) => o.id === a.id)) ||
        v.route.some((a) => !old.route.some((o) => o.id === a.id));
      const removed = old.route.find(
        (a) => !v.route.some((o) => o.id === a.id) && !v.done.some((o) => o.id === a.id),
      );
      if (removed) toast.warning('Pedido #' + removed.number + ' cancelado ou retirado pela loja.');
      else if (added) toast.info('Nova entrega disponível');
      if (removed || added) {
        navigator.vibrate?.(200);
        void sound.play();
      }
      const changed = v.route.find(
        (a) =>
          old.route.find((o) => o.id === a.id)?.issue !== a.issue &&
          old.route.some((o) => o.id === a.id),
      );
      if (changed) {
        toast.info('#' + changed.number + ' · ' + (changed.issue || 'Tente entregar novamente'));
        void sound.play();
      }
      if (old.shift && !v.shift) router.refresh();
      data.current = v;
      setView(v);
      setError('');
      try {
        saveRoute(key, v);
      } catch {
        setError('Sem espaço para guardar a rota. Libere espaço no aparelho.');
      }
    } catch {
      setOffline(true);
    }
  }
  async function sync() {
    if (lock.current) {
      syncAgain.current = true;
      return;
    }
    lock.current = true;
    try {
      if (!navigator.onLine) {
        setOffline(true);
        return;
      }
      const flush = () =>
        drain(queue, async (item) => {
          const result = await runCourier(item);
          if (!result.success) {
            if (result.error.code === 'SERVICE_BUSY') throw Error();
            return result.error.message;
          }
          localStorage.removeItem(key);
        });
      if (navigator.locks) await navigator.locks.request(queue, flush);
      else await flush();
      await refresh();
      setWaiting(readQueue(queue));
    } catch {
      setOffline(true);
    } finally {
      lock.current = false;
      if (syncAgain.current) {
        syncAgain.current = false;
        void sync();
      }
    }
  }
  const invalidate = useEffectEvent(() => {
    seq.current++;
  });
  const check = useEffectEvent(() => void sync());
  useEffect(() => {
    const offline = () => setOffline(true);
    const update = () => check();
    const start = window.setTimeout(() => {
      try {
        setWaiting(readQueue(queue));
        saveRoute(key, initial);
      } catch {
        setError('Armazenamento indisponível. Use uma conexão ativa.');
      }
      update();
    }, 0);
    const timer = window.setInterval(() => {
      const serverTime = Date.now() + clockOffset.current;
      setNow(serverTime);
      if (data.current.route.some((s) => s.due && s.due <= serverTime)) check();
    }, 1000);
    const poll = window.setInterval(update, 15000);
    window.addEventListener('online', update);
    window.addEventListener('offline', offline);
    window.addEventListener('focus', update);
    const channel = isPusherConfigured()
      ? getPusherClient().subscribe(privateTeamAccessChannel(tenantId, userId))
      : null;
    channel?.bind(COURIER_DELIVERIES_CHANGED_EVENT, update);
    return () => {
      invalidate();
      window.clearTimeout(start);
      window.clearInterval(timer);
      window.clearInterval(poll);
      window.removeEventListener('online', update);
      window.removeEventListener('offline', offline);
      window.removeEventListener('focus', update);
      channel?.unbind(COURIER_DELIVERIES_CHANGED_EVENT, update);
    };
  }, [initial, key, queue, tenantId, userId]);
  async function send(body: Command) {
    if (busy) return false;
    const req = { storeId, body, id: crypto.randomUUID() };
    if (body.kind === 'deliver' || body.kind === 'issue') {
      try {
        const items = readQueue(queue);
        if (items.some((i) => 'orderId' in i.body && i.body.orderId === body.orderId)) return false;
        items.push({ ...req, number: view.route.find((s) => s.id === body.orderId)?.number });
        localStorage.setItem(queue, JSON.stringify(items));
        setWaiting(items);
        void sync();
        return true;
      } catch {
        setError('Não foi possível guardar a ação. Libere espaço e tente de novo.');
        return false;
      }
    }
    if (!navigator.onLine) {
      setOffline(true);
      return false;
    }
    if (body.kind === 'close' && waiting.length) {
      setError('Confira os envios pendentes antes do acerto.');
      return false;
    }
    setBusy(true);
    try {
      const r = await runCourier(req);
      if (!r.success) {
        await refresh();
        toast.error(r.error.message);
        return false;
      }
      if (body.kind === 'close') localStorage.removeItem(key);
      await refresh();
      return true;
    } catch {
      setOffline(true);
      return false;
    } finally {
      setBusy(false);
    }
  }
  function discard(id: string) {
    if (lock.current) return;
    const items = readQueue(queue).filter((i) => i.id !== id);
    localStorage.setItem(queue, JSON.stringify(items));
    setWaiting(items);
    void sync();
  }
  return { view, waiting, error, offline, now, busy, send, discard, sync, sound };
}
