'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { RotateCcw, Store } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { repeatOrderIntoCart } from '@/features/storefront/repeat-order';

/**
 * Próximo passo depois que o pedido termina: repetir o pedido (itens atuais,
 * preços de hoje) ou voltar ao cardápio. Sem isso a página virava beco sem saída.
 */
export function OrderFinishedActions({
  storeId,
  storeSlug,
  trackingToken,
  canRepeat,
}: {
  storeId?: string;
  storeSlug: string;
  trackingToken: string;
  canRepeat: boolean;
}) {
  const router = useRouter();
  const [repeating, setRepeating] = useState(false);
  const menuHref = `/${encodeURIComponent(storeSlug)}`;

  async function repeat() {
    if (!storeId) return;
    setRepeating(true);
    try {
      const result = await repeatOrderIntoCart({
        storeId,
        storeSlug,
        reference: { trackingToken },
      });
      if (result.addedQuantity > 0) {
        toast.success(
          result.priceChanged
            ? 'Itens adicionados à sacola com os preços de hoje.'
            : 'Itens adicionados à sacola.',
        );
      }
      if (result.issueCount > 0) {
        toast.warning('Alguns itens mudaram e precisam ser escolhidos de novo no cardápio.');
      }
      router.push(result.addedQuantity > 0 ? `${menuHref}/cart` : menuHref);
    } catch {
      toast.error('Não foi possível repetir este pedido agora.');
    } finally {
      setRepeating(false);
    }
  }

  return (
    <div className="mt-4 grid gap-2 sm:grid-cols-2" data-testid="order-finished-actions">
      {canRepeat && storeId ? (
        <Button
          type="button"
          className="storefront-primary-action w-full"
          onClick={() => void repeat()}
          disabled={repeating}
        >
          <RotateCcw aria-hidden="true" />
          {repeating ? 'Montando a sacola…' : 'Pedir de novo'}
        </Button>
      ) : null}
      <Button asChild variant="outline" className="w-full">
        <Link href={menuHref}>
          <Store aria-hidden="true" /> Voltar ao cardápio
        </Link>
      </Button>
    </div>
  );
}
