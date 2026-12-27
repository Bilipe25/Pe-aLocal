'use client';

import { LoaderCircle, Volume2, VolumeX } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useNotifications } from '@/features/notifications/components/notifications-provider';
import { useOrderNotificationSound } from '@/hooks/use-order-notification-sound';

/** O mesmo som da Central: ligar aqui ou lá dá no mesmo. */
export function OrderSoundCard({ scope }: { scope: string }) {
  const ownSound = useOrderNotificationSound(scope);
  // Com o sininho ligado, o som é um só para o painel inteiro.
  const sound = useNotifications()?.sound ?? ownSound;
  const Icon = sound.enabled ? Volume2 : VolumeX;
  return (
    <section
      aria-label="Som da Central"
      className="bg-surface shadow-card flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl p-4 sm:p-5"
    >
      <Icon className="size-6 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1 basis-40">
        <h2 className="font-semibold">Som da Central</h2>
        <p className="text-text-secondary mt-1 text-sm leading-snug">
          Toca quando chega um pedido novo e o painel está aberto neste aparelho.
        </p>
        {sound.error ? (
          <p role="status" className="mt-1 text-sm">
            {sound.error}
          </p>
        ) : null}
      </div>
      <Button
        type="button"
        variant="outline"
        className="h-11"
        disabled={sound.isActivating}
        onClick={() => void sound.toggle()}
      >
        {sound.isActivating ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : null}
        {sound.enabled ? 'Desligar som' : 'Ligar som'}
      </Button>
    </section>
  );
}
