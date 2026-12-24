'use client';

import { useState } from 'react';
import { toast } from 'sonner';

import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Switch } from '@/components/ui/switch';
import { setAutoPauseAction } from '@/features/billing/admin-actions';

const NAMES_SHOWN = 5;

function storeList(names: string[]) {
  const extra = names.length - NAMES_SHOWN;
  return `${names.slice(0, NAMES_SHOWN).join(', ')}${extra > 0 ? ` e mais ${extra}` : ''}`;
}

/** Chave da pausa automática. Diz antes quem para e quando. */
export function AutoPauseSwitch({
  enabled,
  pausingOn,
  pausingNames,
}: {
  enabled: boolean;
  /** Primeiro dia possível de pausa se for ligada hoje, já escrito. */
  pausingOn: string;
  pausingNames: string[];
}) {
  const [confirming, setConfirming] = useState(false);
  const description = enabled
    ? 'As lojas pausadas voltam a receber pedidos agora, e nenhuma outra é pausada. As faturas continuam valendo.'
    : `A loja que passar do prazo de atraso para de receber pedidos novos. Ninguém é pausado antes de ${pausingOn}. ${
        pausingNames.length === 0
          ? 'Hoje nenhuma loja está perto disso.'
          : `Se não pagarem até lá: ${storeList(pausingNames)}.`
      }`;
  return (
    <>
      <Switch
        checked={enabled}
        onCheckedChange={() => setConfirming(true)}
        aria-labelledby="auto-pause"
      />
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={enabled ? 'Desligar a pausa automática?' : 'Ligar a pausa automática?'}
        description={description}
        confirmLabel={enabled ? 'Desligar' : 'Ligar'}
        pendingLabel="Salvando…"
        onConfirm={async () => {
          const result = await setAutoPauseAction(!enabled);
          if (!result.success) {
            toast.error(result.error.message);
            return false;
          }
          toast.success(enabled ? 'Pausa automática desligada.' : 'Pausa automática ligada.');
        }}
      />
    </>
  );
}
