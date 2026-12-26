'use client';

import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import type { ActionResult } from '@/server/errors';

import { cancelAnnouncementAction, withdrawAnnouncementAction } from '../actions';

const COPY = {
  cancel: {
    button: 'Cancelar envio',
    title: 'Cancelar este aviso?',
    description: 'Ele não será enviado a nenhuma loja e fica no histórico como cancelado.',
    confirm: 'Cancelar envio',
    done: 'Envio cancelado.',
    run: cancelAnnouncementAction,
  },
  withdraw: {
    button: 'Retirar do sininho',
    title: 'Retirar este aviso?',
    description:
      'Ele sai do sininho e da faixa de todas as lojas. Aqui no histórico, continua com quem já leu.',
    confirm: 'Retirar aviso',
    done: 'Aviso retirado.',
    run: withdrawAnnouncementAction,
  },
} satisfies Record<
  string,
  { run: (id: string) => Promise<ActionResult> } & Record<string, unknown>
>;

export function AnnouncementEndButton({ id, action }: { id: string; action: keyof typeof COPY }) {
  const copy = COPY[action];
  return (
    <ConfirmDialog
      trigger={<Button variant="outline">{copy.button}</Button>}
      title={copy.title}
      description={copy.description}
      confirmLabel={copy.confirm}
      cancelLabel="Voltar"
      destructive
      onConfirm={async () => {
        const result = await copy.run(id).catch(() => null);
        if (result?.success) toast.success(copy.done);
        else toast.error(result?.error.message ?? 'Sem conexão. Tente de novo.');
        return Boolean(result?.success);
      }}
    />
  );
}
