'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { CirclePause, LockKeyhole, Store } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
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
          ? 'Pedidos pausados temporariamente.'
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

  return (
    <div>
      <h2 className="text-text-primary text-sm font-semibold">Recebimento de pedidos</h2>
      <p className="text-text-secondary mt-1 text-sm">
        O horário automático segue o expediente da loja. Pausar ou fechar também bloqueia os
        agendamentos.
      </p>
      <div
        className="mt-3 grid gap-2 sm:flex sm:flex-wrap"
        role="group"
        aria-label="Status da loja"
      >
        <Button
          type="button"
          variant={status === 'OPEN' ? 'default' : 'outline'}
          className="px-2 sm:px-4"
          aria-pressed={status === 'OPEN'}
          disabled={pending || status === 'OPEN'}
          onClick={openStore}
        >
          <Store aria-hidden="true" />{' '}
          {status === 'OPEN' ? 'Horário automático ativo' : 'Seguir horários'}
        </Button>

        <ConfirmDialog
          title="Pausar novos pedidos?"
          description="O cardápio continuará disponível para consulta, mas os clientes não poderão adicionar produtos enquanto a loja estiver pausada."
          confirmLabel="Pausar pedidos"
          onConfirm={() => changeStatus('PAUSED')}
          trigger={
            <Button
              type="button"
              variant={status === 'PAUSED' ? 'secondary' : 'outline'}
              className="w-full px-2 sm:w-auto sm:px-4"
              aria-pressed={status === 'PAUSED'}
              disabled={status === 'PAUSED'}
            >
              <CirclePause aria-hidden="true" /> {status === 'PAUSED' ? 'Pausada' : 'Pausar'}
            </Button>
          }
        />

        <ConfirmDialog
          title="Fechar a loja agora?"
          description="Novos pedidos serão bloqueados. Os pedidos já recebidos continuam disponíveis no painel."
          confirmLabel="Fechar loja"
          onConfirm={() => changeStatus('CLOSED')}
          trigger={
            <Button
              type="button"
              variant={status === 'CLOSED' ? 'secondary' : 'outline'}
              className="w-full px-2 sm:w-auto sm:px-4"
              aria-pressed={status === 'CLOSED'}
              disabled={status === 'CLOSED'}
            >
              <LockKeyhole aria-hidden="true" />{' '}
              {status === 'CLOSED' ? 'Fechada' : 'Fechar manualmente'}
            </Button>
          }
        />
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
