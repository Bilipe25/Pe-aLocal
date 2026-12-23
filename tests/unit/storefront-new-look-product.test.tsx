import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ProductModal } from '@/components/storefront/product-modal';
import { StorefrontLookProvider } from '@/components/storefront/storefront-look-context';
import { useCartStore } from '@/stores/cart-store';
import type {
  PublicStorefrontOptionGroupDto,
  PublicStorefrontProductDetailDto,
} from '@/types/storefront';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const scrollIntoView = vi.fn();

const DONENESS: PublicStorefrontOptionGroupDto = {
  id: 'doneness',
  title: 'Ponto da carne',
  description: null,
  isRequired: true,
  isMultiple: false,
  minSelections: 1,
  maxSelections: 1,
  options: [
    { id: 'medium', name: 'Ao ponto', price: 0 },
    { id: 'well', name: 'Bem passado', price: 0 },
  ],
};
const EXTRAS: PublicStorefrontOptionGroupDto = {
  id: 'extras',
  title: 'Turbine seu lanche',
  description: null,
  isRequired: false,
  isMultiple: true,
  minSelections: 0,
  maxSelections: 2,
  options: [{ id: 'cheddar', name: 'Cheddar', price: 300 }],
};
const SIDES: PublicStorefrontOptionGroupDto = {
  id: 'sides',
  title: 'Acompanhamentos',
  description: null,
  isRequired: true,
  isMultiple: true,
  minSelections: 2,
  maxSelections: 2,
  options: [
    { id: 'rice', name: 'Arroz', price: 0 },
    { id: 'beans', name: 'Feijão', price: 0 },
  ],
};

function modal({
  groups = [EXTRAS, DONENESS],
  newLook = true,
  storeOpen = true,
}: {
  groups?: PublicStorefrontOptionGroupDto[];
  newLook?: boolean;
  storeOpen?: boolean;
} = {}) {
  const product: PublicStorefrontProductDetailDto = {
    id: 'burger',
    name: 'X-Bacon',
    description: null,
    imageUrl: null,
    imageAssetId: null,
    basePrice: 2990,
    isFeatured: false,
    isSoldOut: false,
    allowNotes: true,
    optionGroups: groups,
  };
  return (
    <StorefrontLookProvider newLook={newLook}>
      <ProductModal
        product={product}
        detail={product}
        detailStatus="success"
        onRetry={() => undefined}
        onClose={() => undefined}
        storeOpen={storeOpen}
        showAddedToast={false}
        onFavoriteToggle={() => undefined}
      />
    </StorefrontLookProvider>
  );
}

const cartItems = () => useCartStore.getState().items;

beforeEach(() => {
  vi.clearAllMocks();
  Element.prototype.scrollIntoView = scrollIntoView;
  useCartStore.setState({ storeId: null, storeSlug: null, items: [], couponCode: null });
});

describe('produto no visual novo', () => {
  it('leva ao grupo que falta em vez de apagar o botão', () => {
    render(modal());
    const add = screen.getByRole('button', { name: /^Adicionar/ });
    expect(add).toBeEnabled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    fireEvent.click(add);

    expect(cartItems()).toHaveLength(0);
    expect(screen.getByRole('alert')).toHaveTextContent('Escolha uma opção para continuar');
    expect(screen.getByRole('radiogroup')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('radiogroup')).toHaveAccessibleDescription(/Escolha uma opção/);
    expect(screen.getByRole('radio', { name: 'Ao ponto' })).toHaveFocus();
    expect(scrollIntoView.mock.contexts[0]).toHaveAttribute('data-option-group', 'doneness');
  });

  it('ao escolher, tira o alerta, mostra a escolha no cabeçalho e adiciona', () => {
    render(modal());
    fireEvent.click(screen.getByRole('button', { name: /^Adicionar/ }));
    fireEvent.click(screen.getByRole('radio', { name: 'Ao ponto' }));

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(document.querySelector('.storefront-option-group-badge.is-done')).toHaveTextContent(
      'Ao ponto',
    );

    fireEvent.click(screen.getByRole('checkbox', { name: /Cheddar/ }));
    expect(screen.getByText('1 de 2')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Adicionar.*32,90/ }));
    expect(cartItems()).toMatchObject([{ productId: 'burger', unitPrice: 3290 }]);
  });

  it('com mais de um grupo faltando, vai primeiro ao de cima e depois ao seguinte', () => {
    render(modal({ groups: [DONENESS, SIDES] }));
    fireEvent.click(screen.getByRole('button', { name: /^Adicionar/ }));
    expect(screen.getByRole('radio', { name: 'Ao ponto' })).toHaveFocus();

    fireEvent.click(screen.getByRole('radio', { name: 'Ao ponto' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Arroz' }));
    fireEvent.click(screen.getByRole('button', { name: /^Adicionar/ }));

    expect(scrollIntoView.mock.contexts[1]).toHaveAttribute('data-option-group', 'sides');
    expect(screen.getByRole('alert')).toHaveTextContent('Escolha mais 1 opção para continuar');
    expect(cartItems()).toHaveLength(0);
  });

  it('não repete a regra quando a loja já escreveu a instrução', () => {
    render(modal({ groups: [{ ...DONENESS, description: 'Como prefere a carne?' }, SIDES] }));

    expect(screen.getByText('Como prefere a carne?')).toBeInTheDocument();
    expect(screen.queryByText('Escolha 1')).not.toBeInTheDocument();
    expect(screen.getByText('Escolha 2')).toBeInTheDocument();
  });

  it('o fechar vem antes do favorito na ordem do teclado', () => {
    render(modal());
    const names = screen
      .getAllByRole('button')
      .slice(0, 2)
      .map((button) => button.getAttribute('aria-label'));
    expect(names).toEqual(['Fechar detalhes de X-Bacon', 'Favoritar X-Bacon']);
  });

  it('com a loja fechada o botão continua desligado', () => {
    render(modal({ storeOpen: false }));
    expect(screen.getByRole('button', { name: 'Loja fechada' })).toBeDisabled();
  });

  it('com a chave desligada mantém o botão apagado e a mensagem de sempre', () => {
    render(modal({ newLook: false }));

    expect(screen.getByRole('button', { name: /^Adicionar/ })).toBeDisabled();
    expect(
      screen.getByText('Escolha as opções obrigatórias em: Ponto da carne.'),
    ).toBeInTheDocument();
    expect(document.querySelector('.storefront-option-group')).toBeNull();
    expect(screen.getByText('Obrigatório')).toHaveClass('storefront-selection-badge');
  });
});
