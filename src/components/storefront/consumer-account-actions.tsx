'use client';

import { LogOut, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';

import { startNavigationProgress } from '@/lib/navigation/navigation-progress';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export function ConsumerLogoutButton({ storeSlug }: { storeSlug: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <Button
      type="button"
      variant="outline"
      className="w-full"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const response = await fetch(
            `/api/storefront/${encodeURIComponent(storeSlug)}/consumer-auth/logout`,
            {
              method: 'POST',
              cache: 'no-store',
              headers: { 'Content-Type': 'application/json' },
              body: '{}',
            },
          ).catch(() => null);
          if (!response?.ok) {
            toast.error('Não conseguimos sair agora. Confira a internet e tente de novo.');
            return;
          }
          const href = `/${storeSlug}/orders`;
          startNavigationProgress(href);
          // Depois do await a troca de tela precisa de outra transição para manter "Saindo…".
          startTransition(() => {
            router.replace(href);
            router.refresh();
          });
        })
      }
    >
      <LogOut aria-hidden="true" />
      {pending ? 'Saindo…' : 'Sair'}
    </Button>
  );
}

export function ConsumerDeleteAccount({ storeSlug }: { storeSlug: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const [pending, startTransition] = useTransition();

  function remove() {
    startTransition(async () => {
      const response = await fetch(
        `/api/storefront/${encodeURIComponent(storeSlug)}/consumer/account`,
        {
          method: 'DELETE',
          cache: 'no-store',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ confirm: 'EXCLUIR' }),
        },
      ).catch(() => null);
      if (!response?.ok) {
        toast.error('Não conseguimos excluir a conta agora. Tente de novo em alguns minutos.');
        return;
      }
      toast.success('Sua conta foi excluída.');
      startTransition(() => {
        router.replace(`/${storeSlug}`);
        router.refresh();
      });
    });
  }

  if (!open) {
    return (
      <Button
        type="button"
        variant="ghost"
        className="text-error w-full"
        onClick={() => setOpen(true)}
      >
        <Trash2 aria-hidden="true" />
        Excluir minha conta
      </Button>
    );
  }

  return (
    <div className="bg-error-light rounded-xl p-4">
      <h2 className="text-error font-bold">Excluir minha conta</h2>
      <p className="mt-1 text-sm">
        Apagamos seu e-mail, seus favoritos e suas preferências, e saímos de todos os aparelhos. Os
        pedidos já feitos continuam com as lojas, porque elas precisam deles para o caixa. Não dá
        para desfazer.
      </p>
      <div className="mt-3 grid gap-2">
        <Label htmlFor="consumer-delete-confirm">Digite EXCLUIR para confirmar</Label>
        <Input
          id="consumer-delete-confirm"
          autoComplete="off"
          value={confirmText}
          onChange={(event) => setConfirmText(event.target.value)}
        />
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          type="button"
          variant="destructive"
          disabled={pending || confirmText.trim().toUpperCase() !== 'EXCLUIR'}
          onClick={remove}
        >
          {pending ? 'Excluindo…' : 'Excluir conta'}
        </Button>
        <Button type="button" variant="ghost" disabled={pending} onClick={() => setOpen(false)}>
          Cancelar
        </Button>
      </div>
    </div>
  );
}
