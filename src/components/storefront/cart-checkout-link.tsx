'use client';

import { Loader2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';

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
}: CartCheckoutLinkProps) {
  const router = useRouter();
  const [queued, setQueued] = useState(false);

  useEffect(() => {
    if (queued && !updating) router.push(href);
  }, [href, queued, router, updating]);

  return (
    <Button asChild className="storefront-primary-action storefront-cart-continue">
      <Link
        href={href}
        data-cart-summary-action
        aria-busy={queued || undefined}
        onClick={(event) => {
          onContinue?.();
          if (!updating) return;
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
