'use client';

import { ArrowRight, ReceiptText } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import { getDiningVisitAction } from '@/features/dining-room/actions';
import {
  forgetDiningVisit,
  readDiningVisit,
  rememberDiningVisit,
  type DiningVisit,
} from '@/lib/storefront/dining-visit';
import { useCartStore } from '@/stores/cart-store';

type VisitLocation = { tableLabel: string; tableToken: string; cartScopeId: string };

/**
 * Reencontra o atendimento da mesa neste aparelho: volta aos pedidos e à conta
 * depois de fechar a página e avisa quando a equipe trocou o cliente de mesa.
 */
export function DiningVisitNotice({
  cartScopeId,
  tableToken,
  storeSlug,
  movedOnly = false,
  showOrder = false,
  refreshKey = 0,
}: {
  cartScopeId: string;
  tableToken: string;
  storeSlug: string;
  /** Na sacola e no fechamento do pedido só interessa a troca de mesa. */
  movedOnly?: boolean;
  /** Mostra também o atalho para o último pedido feito neste aparelho. */
  showOrder?: boolean;
  /** Mude o valor para conferir de novo, por exemplo quando o envio é recusado. */
  refreshKey?: number;
}) {
  const router = useRouter();
  const [visit, setVisit] = useState<DiningVisit | null>(null);
  const [location, setLocation] = useState<VisitLocation | null>(null);

  useEffect(() => {
    const stored = readDiningVisit(cartScopeId);
    if (!stored) return;
    let active = true;
    void getDiningVisitAction(stored.sessionToken)
      .catch(() => null)
      .then((result) => {
        if (!active) return;
        if (result?.success && result.data.state === 'ENDED') {
          forgetDiningVisit(cartScopeId);
          setVisit(null);
          setLocation(null);
          return;
        }
        // Sem resposta do servidor o atalho continua útil: a página confere de novo.
        setVisit(stored);
        setLocation(result?.success && result.data.state === 'OPEN' ? result.data : null);
      });
    return () => {
      active = false;
    };
  }, [cartScopeId, refreshKey]);

  if (!visit) return null;
  const moved = location && location.tableToken !== tableToken ? location : null;

  function continueAtNewTable() {
    if (!visit || !moved) return;
    const cart = useCartStore.getState();
    const snapshot = cart.storeId === cartScopeId ? cart.getSnapshot() : null;
    cart.setStore(moved.cartScopeId, storeSlug);
    if (snapshot?.items.length) {
      cart.restoreSnapshot(snapshot, useCartStore.getState().revision);
    }
    rememberDiningVisit(moved.cartScopeId, visit);
    router.push(`/q/${moved.tableToken}${snapshot?.items.length ? '/cart' : ''}`);
  }

  if (moved) {
    return (
      <div className="dining-visit-notice" role="status">
        <p>
          Seu atendimento foi para a <strong>{moved.tableLabel}</strong>. Continue por lá para o
          pedido chegar no lugar certo.
        </p>
        <Button type="button" className="storefront-primary-action" onClick={continueAtNewTable}>
          Continuar na {moved.tableLabel} <ArrowRight aria-hidden="true" />
        </Button>
      </div>
    );
  }
  if (movedOnly) return null;
  return (
    <nav className="dining-visit-notice" aria-label="Seu atendimento">
      {showOrder ? (
        <Button asChild className="storefront-primary-action">
          <Link href={`/q/${visit.orderTableToken}/order/${visit.orderToken}`}>
            Acompanhar pedido #{visit.orderNumber}
          </Link>
        </Button>
      ) : null}
      <Button asChild variant="outline">
        <Link href={`/q/s/${visit.sessionToken}`}>
          <ReceiptText aria-hidden="true" /> Ver pedidos e conta
        </Link>
      </Button>
    </nav>
  );
}
