'use client';

import Link from 'next/link';
import { RotateCcw, Store } from 'lucide-react';

import {
  REPEAT_ORDER_BUSY_LABEL,
  REPEAT_ORDER_LABEL,
  useRepeatOrder,
} from '@/components/storefront/use-repeat-order';
import { Button } from '@/components/ui/button';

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
  const menuHref = `/${encodeURIComponent(storeSlug)}`;
  const { repeat, busyKey, dialog } = useRepeatOrder({ storeId, storeSlug });
  const repeating = busyKey !== null;

  return (
    <div className="mt-4 grid gap-2 sm:grid-cols-2" data-testid="order-finished-actions">
      {canRepeat && storeId ? (
        <Button
          type="button"
          className="storefront-primary-action w-full"
          onClick={() => void repeat({ trackingToken }, trackingToken)}
          disabled={repeating}
        >
          <RotateCcw aria-hidden="true" />
          {repeating ? REPEAT_ORDER_BUSY_LABEL : REPEAT_ORDER_LABEL}
        </Button>
      ) : null}
      <Button asChild variant="outline" className="w-full">
        <Link href={menuHref}>
          <Store aria-hidden="true" /> Voltar ao cardápio
        </Link>
      </Button>
      {dialog}
    </div>
  );
}
