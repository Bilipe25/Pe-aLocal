'use client';

import { Link2Off } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { unlinkCustomerAccountAction } from '@/features/customers/actions';

const proofLabels = {
  ORDER_PUBLIC_TOKEN: 'pelo link de um pedido',
  DEVICE_RECOGNITION: 'pelo celular usado nos pedidos',
} as const;

export function CustomerAccountLink({
  customerId,
  linkedAt,
  proof,
}: {
  customerId: string;
  linkedAt: string | null;
  proof: keyof typeof proofLabels | null;
}) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [pending, startTransition] = useTransition();

  if (!linkedAt) {
    return (
      <p className="text-text-secondary mt-2 text-sm">
        Este cliente ainda não criou conta. Os pedidos ficam guardados pelo telefone.
      </p>
    );
  }

  const date = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'medium' }).format(
    new Date(linkedAt),
  );

  function unlink() {
    startTransition(async () => {
      const result = await unlinkCustomerAccountAction(customerId);
      if (!result.success) {
        toast.error(result.error.message);
        return;
      }
      toast.success('Conta desligada desta ficha.');
      setConfirming(false);
      router.refresh();
    });
  }

  return (
    <div className="mt-2">
      <p className="text-sm">
        Tem conta desde {date}
        {proof ? `, ligada ${proofLabels[proof]}` : ''}.
      </p>
      <p className="text-text-secondary mt-1 text-sm">
        Com a conta, o cliente vê pedidos e endereços desta ficha em qualquer aparelho.
      </p>
      {confirming ? (
        <div className="bg-error-light mt-3 rounded-lg p-3">
          <p className="text-error text-sm font-semibold">
            Desligar a conta? A pessoa deixa de ver os pedidos e endereços desta ficha. Os pedidos
            continuam na loja e ela pode ligar de novo depois.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button type="button" variant="destructive" disabled={pending} onClick={unlink}>
              {pending ? 'Desligando…' : 'Desligar conta'}
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={pending}
              onClick={() => setConfirming(false)}
            >
              Cancelar
            </Button>
          </div>
        </div>
      ) : (
        <Button
          type="button"
          variant="outline"
          className="mt-3"
          onClick={() => setConfirming(true)}
        >
          <Link2Off aria-hidden="true" />
          Desligar conta
        </Button>
      )}
    </div>
  );
}
