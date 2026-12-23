import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { ProductModal } from '@/components/storefront/product-modal';
import { useCartStore } from '@/stores/cart-store';
import type {
  PublicStorefrontProductDetailDto,
  PublicStorefrontProductSummaryDto,
} from '@/types/storefront';

const product: PublicStorefrontProductSummaryDto = {
  id: 'product-1',
  name: 'X-Bacon especial',
  description: 'Pão, carne, bacon e queijo',
  imageUrl: '/api/store-assets/asset-1?width=384',
  imageAssetId: 'asset-1',
  basePrice: 2_500,
  isFeatured: false,
  isSoldOut: false,
};

describe('detalhe fullscreen do produto', () => {
  afterEach(() => {
    useCartStore.setState({ storeId: null, storeSlug: null, items: [], couponCode: null });
  });

  it('mostra o summary no primeiro frame e limita o loading à configuração', () => {
    render(
      <ProductModal
        product={product}
        detail={null}
        detailStatus="loading"
        onRetry={() => undefined}
        onClose={() => undefined}
        storeOpen
      />,
    );

    expect(screen.getByRole('dialog')).toHaveTextContent('X-Bacon especial');
    expect(screen.getByRole('dialog')).toHaveTextContent('Pão, carne, bacon e queijo');
    expect(screen.getByRole('dialog')).toHaveTextContent('R$ 25,00');
    expect(document.querySelector('#product-details-loading')).toHaveTextContent(
      'Preparando adicionais e opções do produto.',
    );
    expect(screen.getByRole('button', { name: 'Preparando opções…' })).toBeDisabled();
  });

  it('reutiliza a variante do card como preview e prioriza a imagem fullscreen', () => {
    render(
      <ProductModal
        product={product}
        detail={null}
        detailStatus="loading"
        onRetry={() => undefined}
        onClose={() => undefined}
        storeOpen
      />,
    );

    const preview = document.querySelector('.storefront-product-image-preview');
    const criticalImage = document.querySelector('.storefront-product-image');
    expect(preview).toHaveAttribute('src', '/api/store-assets/asset-1?width=384');
    expect(criticalImage).toHaveAttribute('loading', 'eager');
    expect(criticalImage).toHaveAttribute('fetchpriority', 'high');
    expect(criticalImage).toHaveAttribute('data-asset-target-width', '768');
  });

  it('na pizza com tamanhos pede o tamanho primeiro e cobra o sabor no preço do tamanho', () => {
    const pizza: PublicStorefrontProductSummaryDto = {
      ...product,
      id: 'pizza',
      name: 'Pizza',
      basePrice: 0,
      imageUrl: null,
      imageAssetId: null,
    };
    const detail: PublicStorefrontProductDetailDto = {
      ...pizza,
      allowNotes: false,
      optionGroups: [
        {
          id: 'flavors',
          title: 'Sabores',
          description: null,
          isRequired: true,
          isMultiple: true,
          minSelections: 1,
          maxSelections: 4,
          pricingMode: 'AVERAGE',
          options: [
            {
              id: 'calabresa',
              name: 'Calabresa',
              price: 4000,
              description: 'Molho, mussarela e calabresa',
              sizePrices: [
                { sizeOptionId: 'small', price: 3000 },
                { sizeOptionId: 'large', price: 6000 },
              ],
            },
            {
              id: 'margherita',
              name: 'Margherita',
              price: 4000,
              sizePrices: [
                { sizeOptionId: 'small', price: 2800 },
                { sizeOptionId: 'large', price: 5000 },
              ],
            },
            { id: 'atum', name: 'Atum', price: 4000 },
          ],
        },
        {
          id: 'sizes',
          title: 'Tamanho',
          description: null,
          isRequired: true,
          isMultiple: false,
          minSelections: 1,
          maxSelections: 1,
          pricingMode: 'SUM',
          kind: 'SIZE',
          options: [
            { id: 'small', name: 'Pequena', price: 0, maxFlavors: 2 },
            { id: 'large', name: 'Grande', price: 0, maxFlavors: 4 },
          ],
        },
      ],
    };
    render(
      <ProductModal
        product={pizza}
        detail={detail}
        detailStatus="success"
        onRetry={() => undefined}
        onClose={() => undefined}
        storeOpen
      />,
    );

    const headings = screen.getAllByRole('heading', { level: 3 }).map((node) => node.textContent);
    expect(headings.indexOf('Tamanho')).toBeLessThan(headings.indexOf('Sabores'));
    expect(screen.getByRole('dialog')).toHaveTextContent('A partir de');
    expect(screen.getByRole('dialog')).toHaveTextContent('R$ 28,00');
    expect(screen.getByText('Molho, mussarela e calabresa')).toBeInTheDocument();
    expect(screen.getByText('Até 2 sabores')).toBeInTheDocument();
    // Sem tamanho, o botão mostra onde falta em vez de ficar apagado.
    fireEvent.click(screen.getByRole('button', { name: 'Escolha o tamanho' }));
    expect(screen.getAllByRole('alert')).toHaveLength(2);

    fireEvent.click(screen.getByRole('radio', { name: /Grande/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Calabresa/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Margherita/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Atum/ }));
    const flavors = screen.getByRole('group', { name: 'Sabores' });
    expect(within(flavors).getByRole('checkbox', { name: /Calabresa/ })).toHaveTextContent(
      'R$ 60,00',
    );
    expect(document.querySelector('.pizza-split-preview')).not.toBeNull();

    // Pequena aceita 2 sabores: o terceiro sai e o preço volta ao da pequena.
    fireEvent.click(screen.getByRole('radio', { name: /Pequena/ }));
    expect(within(flavors).getAllByRole('checkbox', { checked: true })).toHaveLength(2);
    expect(screen.getByRole('button', { name: /Adicionar · R\$\s29,00/ })).toBeEnabled();
  });
});
