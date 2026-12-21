'use client';

import { useState, useTransition, useRef, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { CirclePause, LockKeyhole, Store } from 'lucide-react';

import { Button } from '@/components/ui/button';

import { toggleStoreStatusAction } from '@/features/stores/actions';
import {
  StoreLiveCelebration,
  markStoreLiveCelebrated,
  wasStoreLiveCelebrated,
} from '@/features/stores/components/store-live-celebration';

type StoreStatus = 'OPEN' | 'CLOSED' | 'PAUSED';

export function StoreStatusControl({
  storeId,
  status,
  expectedConfigurationVersion,
  share,
}: {
  storeId: string;
  status: StoreStatus;
  expectedConfigurationVersion: number;
  /** Link público: com ele, a primeira abertura da loja vira comemoração com link e QR. */
  share?: { storeName: string; storeUrl: string };
}) {
  const [confirmation, setConfirmation] = useState<'PAUSED' | 'CLOSED' | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const pause = useRef<HTMLButtonElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const previous = useRef<'PAUSED' | 'CLOSED' | null>(null);
  useEffect(() => {
    if (confirmation) heading.current?.focus();
    else if (previous.current) (previous.current === 'PAUSED' ? pause : close).current?.focus();
  }, [confirmation]);
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [configurationVersion, setConfigurationVersion] = useState(expectedConfigurationVersion);
  const [celebrating, setCelebrating] = useState(false);

  async function changeStatus(nextStatus: StoreStatus) {
    const result = await toggleStoreStatusAction(storeId, configurationVersion, nextStatus);
    if (!result.success) {
      toast.error(result.error.message);
      return false;
    }

    setConfirmation(null);
    setConfigurationVersion(result.data.configurationVersion);

    if (nextStatus === 'OPEN' && share && !wasStoreLiveCelebrated(storeId)) {
      markStoreLiveCelebrated(storeId);
      setCelebrating(true);
      router.refresh();
      return true;
    }

    toast.success(
      nextStatus === 'OPEN'
        ? 'Horário automático ativado.'
        : nextStatus === 'PAUSED'
          ? 'Pedidos pausados até você retomar.'
          : 'Loja fechada para novos pedidos.',
    );
    router.refresh();
    return true;
  }

  function openStore() {
    startTransition(async () => {
      await changeStatus('OPEN');
    });
  }

  if (confirmation)
    return (
      <div key="confirm" className="status-step" aria-busy={pending}>
        <h2 ref={heading} tabIndex={-1} className="font-semibold">
          {confirmation === 'PAUSED' ? 'Pausar novos pedidos?' : 'Manter a loja fechada?'}
        </h2>
        <p className="text-text-secondary mt-2 text-sm">
          {confirmation === 'PAUSED'
            ? 'O cardápio ficará disponível para consulta. A pausa não termina sozinha.'
            : 'A loja não abrirá no próximo horário programado.'}{' '}
          Novos pedidos e agendamentos ficarão bloqueados. Os pedidos já recebidos continuam no
          painel.
        </p>
        <p className="mt-3 text-sm">
          Para retomar, volte aqui e escolha <strong>Seguir horários da loja</strong>.
        </p>
        <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={() => setConfirmation(null)}
          >
            Cancelar
          </Button>
          <Button
            type="button"
            disabled={pending}
            onClick={() =>
              startTransition(async () => {
                await changeStatus(confirmation);
              })
            }
          >
            {pending
              ? 'Salvando…'
              : confirmation === 'PAUSED'
                ? 'Pausar pedidos'
                : 'Confirmar fechamento'}
          </Button>
        </div>
      </div>
    );

  return (
    <div key="options" className="status-step" aria-busy={pending}>
      <h2 className="text-text-primary text-sm font-semibold">Recebimento de pedidos</h2>
      <p className="text-text-secondary mt-1 text-sm">
        Pause para interromper o atendimento ou mantenha a loja fechada nos próximos turnos. Nos
        dois casos, você precisa retomar manualmente para voltar a receber pedidos e agendamentos.
      </p>
      <div
        className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2"
        role="group"
        aria-label="Status da loja"
      >
        <Button
          type="button"
          variant={status === 'OPEN' ? 'default' : 'outline'}
          className="px-2 sm:col-span-2 sm:px-4"
          aria-pressed={status === 'OPEN'}
          disabled={pending || status === 'OPEN'}
          onClick={openStore}
        >
          <Store aria-hidden="true" />{' '}
          {pending
            ? 'Atualizando…'
            : status === 'OPEN'
              ? 'Seguindo os horários da loja'
              : 'Seguir horários da loja'}
        </Button>

        <Button
          type="button"
          variant="outline"
          disabled={pending || status === 'PAUSED'}
          ref={pause}
          onClick={() => {
            previous.current = 'PAUSED';
            setConfirmation('PAUSED');
          }}
        >
          <CirclePause aria-hidden="true" /> {status === 'PAUSED' ? 'Pedidos pausados' : 'Pausar'}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={pending || status === 'CLOSED'}
          ref={close}
          onClick={() => {
            previous.current = 'CLOSED';
            setConfirmation('CLOSED');
          }}
        >
          <LockKeyhole aria-hidden="true" />{' '}
          {status === 'CLOSED' ? 'Fechada manualmente' : 'Manter loja fechada'}
        </Button>
      </div>
      {share ? (
        <StoreLiveCelebration
          open={celebrating}
          onOpenChange={setCelebrating}
          storeName={share.storeName}
          storeUrl={share.storeUrl}
        />
      ) : null}
    </div>
  );
}
