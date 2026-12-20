'use client';

import { UserX } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { anonymizeCustomerAction } from '@/features/customers/actions';

export function CustomerAnonymize({ customerId }: { customerId: string }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [pending, startTransition] = useTransition();

  function anonymize() {
    startTransition(async () => {
      const result = await anonymizeCustomerAction(customerId);
      if (!result.success) {
        toast.error(result.error.message);
        return;
      }
      toast.success('Dados pessoais removidos.');
      setConfirming(false);
      router.refresh();
    });
  }

  return (
    <div className="mt-2">
      <p className="text-text-secondary text-sm">
        Use quando o cliente pedir para apagar os dados dele. Nome, telefone e endereços somem; os
        pedidos ficam para o caixa e os relatórios, sem dados pessoais.
      </p>
      {confirming ? (
        <div className="bg-error-light mt-3 rounded-lg p-3">
          <p className="text-error text-sm font-semibold">
            Remover os dados deste cliente? Não dá para desfazer.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button type="button" variant="destructive" disabled={pending} onClick={anonymize}>
              {pending ? 'Removendo…' : 'Remover dados'}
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
          <UserX aria-hidden="true" />
          Remover dados do cliente
        </Button>
      )}
    </div>
  );
}
