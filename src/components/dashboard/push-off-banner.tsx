'use client';

import * as Dialog from '@radix-ui/react-dialog';
import { BellOff, LoaderCircle, X } from 'lucide-react';
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { toast } from 'sonner';

import { useStorePushSubscription } from '@/components/dashboard/store-push-subscription';
import { Button } from '@/components/ui/button';
import { PushDeviceCard } from '@/features/notifications/components/push-device-card';
import { MERCHANT_PUSH_ACTIVE_STORAGE_KEY } from '@/lib/web-push/merchant-badge';

const subscribeNever = () => () => undefined;

function rememberedOn() {
  try {
    return window.localStorage?.getItem?.(MERCHANT_PUSH_ACTIVE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

/** Some quando os avisos estão ligados neste aparelho. */
export function PushOffBanner({ storeName }: { storeName: string }) {
  const push = useStorePushSubscription();
  // Até a conferência terminar vale o que o aparelho lembra, para a tela não pular.
  const remembered = useSyncExternalStore(subscribeNever, rememberedOn, () => true);
  const asked = useRef(false);
  const state = push?.state;

  useEffect(() => {
    if (state !== 'enabled' || !asked.current) return;
    asked.current = false;
    toast.success('Avisos ligados neste aparelho.');
  }, [state]);

  if (!push || state === 'blocked') return null;
  if (push.checked ? ['enabled', 'testing', 'disabling'].includes(push.state) : remembered) {
    return null;
  }

  const denied = state === 'permission-denied';
  const needsHelp = denied || state === 'unsupported';
  const busy = !push.checked || state === 'subscribing';
  return (
    <section aria-label="Avisos desligados" className="overview-push-off">
      <BellOff className="size-6 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <strong className="block text-[15px] leading-5">
          {denied ? 'Avisos bloqueados' : 'Avisos desligados'}
        </strong>
        <p className="text-[13px] leading-[18px]" role={push.message ? 'status' : undefined}>
          {state === 'error' && push.message ? push.message : 'Você pode perder pedidos.'}
        </p>
      </div>
      {needsHelp ? (
        <Dialog.Root>
          <Dialog.Trigger asChild>
            <Button type="button" className="overview-push-action">
              {denied ? 'Como liberar' : 'Como ativar'}
            </Button>
          </Dialog.Trigger>
          <Dialog.Portal>
            <Dialog.Overlay className="panel-backdrop bg-tinta/50 fixed inset-0 z-40" />
            <Dialog.Content
              aria-describedby={undefined}
              className="panel-motion panel-motion-sheet bg-surface fixed inset-x-0 bottom-0 z-50 mx-auto max-h-[90dvh] w-full max-w-xl overflow-y-auto rounded-t-2xl p-4 shadow-lg focus:outline-none sm:top-1/2 sm:bottom-auto sm:-translate-y-1/2 sm:rounded-xl"
              style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}
            >
              <div className="mb-3 flex items-center justify-between gap-3">
                <Dialog.Title className="text-lg font-bold">Avisos neste aparelho</Dialog.Title>
                <Dialog.Close asChild>
                  <Button variant="ghost" size="icon" aria-label="Fechar">
                    <X aria-hidden="true" />
                  </Button>
                </Dialog.Close>
              </div>
              <PushDeviceCard storeName={storeName} />
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      ) : (
        <Button
          type="button"
          className="overview-push-action"
          disabled={busy}
          onClick={() => {
            asked.current = true;
            void push.enable();
          }}
        >
          {state === 'subscribing' ? (
            <LoaderCircle className="animate-spin" aria-hidden="true" />
          ) : null}
          Ativar
        </Button>
      )}
    </section>
  );
}
