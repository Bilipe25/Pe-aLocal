'use client';

import { Loader2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import { markLeavingCart } from '@/lib/navigation/cart-to-checkout';

interface CartCheckoutLinkProps {
  href: string;
  label: string;
  hint: string;
  /** `null` enquanto o valor ainda não é certo. */
  amount: string | null;
  /** O servidor ainda está confirmando a última mudança. */
  updating: boolean;
  /** Guarda a escolha da sacola antes de trocar de página. */
  onContinue?: () => void;
  /** Código da próxima tela. Presente, a página também é preparada antes do toque. */
  prepare?: () => Promise<unknown>;
}

/**
 * Botão de continuar da sacola. Não trava enquanto os valores são confirmados: o
 * toque fica guardado e a página avança assim que o servidor responde. Se a
 * resposta impedir o pedido, a sacola troca este botão e o toque é descartado.
 */
export function CartCheckoutLink({
  href,
  label,
  hint,
  amount,
  updating,
  onContinue,
  prepare,
}: CartCheckoutLinkProps) {
  const router = useRouter();
  const [queued, setQueued] = useState(false);

  useEffect(() => {
    if (!queued || updating) return;
    markLeavingCart();
    router.push(href);
  }, [href, queued, router, updating]);

  // A sacola já baixa o código ao abrir. A página com os dados só vem depois do valor
  // confirmado, para não disputar o servidor com ele.
  // Quem tocou antes já vai sair, então a página pode vir junto.
  const ready = Boolean(prepare) && (!updating || queued);

  useEffect(() => {
    if (!ready || !prepare) return;
    const load = () => void prepare().catch(() => undefined);
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(load, { timeout: 1_500 });
      return () => window.cancelIdleCallback(id);
    }
    const timer = window.setTimeout(load, 200);
    return () => window.clearTimeout(timer);
  }, [prepare, ready]);

  return (
    <Button asChild className="storefront-primary-action storefront-cart-continue">
      <Link
        href={href}
        // `true` traz também os dados; o padrão do Next traz só o esqueleto.
        prefetch={ready ? true : null}
        data-cart-summary-action
        aria-busy={queued || undefined}
        onClick={(event) => {
          onContinue?.();
          if (!updating) {
            markLeavingCart();
            return;
          }
          event.preventDefault();
          setQueued(true);
        }}
      >
        <span className="storefront-cart-continue-copy">
          <strong>{label}</strong>
          <span>{queued ? 'Confirmando os valores…' : hint}</span>
        </span>
        {queued ? (
          <Loader2 className="animate-spin" aria-hidden="true" />
        ) : (
          amount && <span className="storefront-cart-continue-amount">{amount}</span>
        )}
      </Link>
    </Button>
  );
}
