'use client';

import { Minus, Plus, SlidersHorizontal } from 'lucide-react';
import { useRef } from 'react';

interface ProductCardCartControlProps {
  name: string;
  /** Unidades na sacola. Acima de zero, o "+" ganha o contador ao lado. */
  quantity: number;
  onAdd: () => void;
  /** Ausente nos produtos com opções: o "+" abre os detalhes e não há contador. */
  onRemove?: () => void;
}

/** Botão "+" do cartão, que vira contador quando o produto simples está na sacola. */
export function ProductCardCartControl({
  name,
  quantity,
  onAdd,
  onRemove,
}: ProductCardCartControlProps) {
  const addRef = useRef<HTMLButtonElement>(null);
  const counting = Boolean(onRemove) && quantity > 0;

  // O "+" é sempre o mesmo botão: quem usa teclado não perde o foco quando o
  // contador aparece.
  return (
    <div
      className={`storefront-product-cart ${counting ? 'is-counting' : ''}`}
      role={counting ? 'group' : undefined}
      aria-label={counting ? `Quantidade de ${name} na sacola` : undefined}
    >
      {counting && (
        <>
          <button
            type="button"
            onClick={() => {
              onRemove?.();
              // O "−" some no zero; o foco volta para o "+".
              if (quantity === 1) addRef.current?.focus({ preventScroll: true });
            }}
            aria-label={quantity === 1 ? `Tirar ${name} da sacola` : `Diminuir ${name}`}
          >
            <Minus aria-hidden="true" />
          </button>
          <span className="storefront-product-cart-count">{quantity}</span>
        </>
      )}
      <button
        key="add"
        ref={addRef}
        type="button"
        onClick={onAdd}
        aria-label={
          onRemove
            ? counting
              ? `Aumentar ${name}`
              : `Adicionar ${name} à sacola`
            : `Ver opções de ${name}`
        }
      >
        {onRemove ? <Plus aria-hidden="true" /> : <SlidersHorizontal aria-hidden="true" />}
      </button>
    </div>
  );
}
