'use client';

import { clearCourierDevice } from '@/features/deliveries/device';
import { Loader2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { toast } from 'sonner';

import { ACCESS_CHANGED_WINDOW_EVENT } from '@/lib/access-denied';
import { privateTeamAccessChannel, TEAM_ACCESS_CHANGED_EVENT } from '@/lib/pusher/channels';
import { getPusherClient, isPusherConfigured } from '@/lib/pusher/client';

const CHECK_INTERVAL_MS = 60_000;
const CONFIRM_DELAY_MS = 1_000;

type Access =
  | { state: 'ACTIVE'; tenantId: string; scope: string }
  | { state: 'SIGNED_OUT' | 'NO_STORE' }
  | { state: 'UNKNOWN' };

async function readAccess(): Promise<Access> {
  try {
    const response = await fetch('/api/dashboard/access', {
      cache: 'no-store',
      credentials: 'same-origin',
    });
    if (response.status === 401) return { state: 'SIGNED_OUT' };
    if (response.status === 403) return { state: 'NO_STORE' };
    if (!response.ok) return { state: 'UNKNOWN' };
    const { tenantId, scope } = (await response.json()) as { tenantId: string; scope: string };
    return { state: 'ACTIVE', tenantId, scope };
  } catch {
    return { state: 'UNKNOWN' };
  }
}

function leaveTo(href: string) {
  // Página inteira: nada da loja continua na memória da aba nem no "voltar".
  window.location.replace(href);
}

/**
 * Fecha ou atualiza o painel aberto quando o acesso da pessoa muda. O aviso em
 * tempo real só pede para conferir; quem decide é o servidor. Sem tempo real,
 * a conferência acontece a cada minuto e ao voltar para a tela.
 */
export function AccessWatcher({
  tenantId,
  userId,
  scope,
}: {
  tenantId: string;
  userId: string;
  scope: string;
}) {
  const router = useRouter();
  const [leaving, setLeaving] = useState(false);
  const checking = useRef(false);
  const checkAgain = useRef(false);
  const announcedScope = useRef(scope);

  async function checkOnce() {
    let access = await readAccess();
    if (access.state === 'SIGNED_OUT') {
      // Uma falha passageira do login não pode derrubar quem está no meio de uma venda.
      await new Promise((resolve) => window.setTimeout(resolve, CONFIRM_DELAY_MS));
      access = await readAccess();
    }
    if (access.state === 'UNKNOWN') return;
    if (access.state === 'ACTIVE' && access.tenantId === tenantId) {
      if (access.scope === scope) return;
      // Continua na loja com outras permissões: atualiza sem perder o que está na tela.
      clearCourierDevice();
      router.refresh();
      window.dispatchEvent(new Event(ACCESS_CHANGED_WINDOW_EVENT));
      if (announcedScope.current !== access.scope) {
        announcedScope.current = access.scope;
        toast.info('Seu acesso mudou. A tela foi atualizada.');
      }
      return;
    }

    clearCourierDevice();
    setLeaving(true);
    if (access.state === 'SIGNED_OUT') {
      const current = `${window.location.pathname}${window.location.search}`;
      leaveTo(`/login?redirect=${encodeURIComponent(current)}`);
    } else {
      leaveTo(access.state === 'NO_STORE' ? '/access-pending' : '/dashboard');
    }
  }

  const check = useEffectEvent(async () => {
    if (leaving) return;
    if (checking.current) {
      checkAgain.current = true;
      return;
    }
    checking.current = true;
    try {
      do {
        checkAgain.current = false;
        await checkOnce();
      } while (checkAgain.current);
    } finally {
      checking.current = false;
    }
  });

  useEffect(() => {
    const checkIfVisible = () => {
      if (document.visibilityState === 'visible') void check();
    };
    const interval = window.setInterval(checkIfVisible, CHECK_INTERVAL_MS);
    document.addEventListener('visibilitychange', checkIfVisible);
    window.addEventListener('online', checkIfVisible);
    window.addEventListener('pageshow', checkIfVisible);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', checkIfVisible);
      window.removeEventListener('online', checkIfVisible);
      window.removeEventListener('pageshow', checkIfVisible);
    };
  }, []);

  useEffect(() => {
    if (!isPusherConfigured()) return;
    const client = getPusherClient();
    const channelName = privateTeamAccessChannel(tenantId, userId);
    const channel = client.subscribe(channelName);
    let subscribedBefore = false;
    const onChanged = () => void check();
    const onSubscribed = () => {
      // Depois de uma queda, o aviso pode ter passado enquanto o aparelho estava sem conexão.
      if (subscribedBefore) void check();
      subscribedBefore = true;
    };
    channel.bind(TEAM_ACCESS_CHANGED_EVENT, onChanged);
    channel.bind('pusher:subscription_succeeded', onSubscribed);
    return () => {
      channel.unbind(TEAM_ACCESS_CHANGED_EVENT, onChanged);
      channel.unbind('pusher:subscription_succeeded', onSubscribed);
      client.unsubscribe(channelName);
    };
  }, [tenantId, userId]);

  if (!leaving) return null;
  return (
    <div
      role="alert"
      className="bg-surface-secondary text-text-primary fixed inset-0 z-[100] flex items-center justify-center gap-3 p-6 text-center"
    >
      <Loader2 className="size-5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
      Seu acesso mudou. Saindo do painel…
    </div>
  );
}
