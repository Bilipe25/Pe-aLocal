import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { ProductCard } from '@/components/storefront/product-card';

const ASSET_ID = '4da03571-bffd-45ef-8c44-20686c487838';
const baseProps = {
  name: 'Burger da casa',
  description: 'Pão, carne e queijo',
  basePrice: 2_500,
  isFeatured: false,
  isSoldOut: false,
  imageUrl: '/imagem-legada.jpg',
  imageAssetId: ASSET_ID,
  onClick: vi.fn(),
  showImage: true,
  showBadges: true,
  presentation: 'LIST' as const,
};

describe('imagem responsiva do produto', () => {
  it('usa o loader do Cloudflare/Images e srcSet com todas as larguras suportadas', () => {
    const { container } = render(<ProductCard {...baseProps} />);

    const image = container.querySelector('img');
    expect(image).not.toBeNull();
    expect(image).toHaveAttribute('src', `/api/store-assets/${ASSET_ID}?width=384`);
    expect(image).toHaveAttribute(
      'srcset',
      expect.stringContaining(`/api/store-assets/${ASSET_ID}?width=96 96w`),
    );
    expect(image).toHaveAttribute(
      'srcset',
      expect.stringContaining(`/api/store-assets/${ASSET_ID}?width=1280 1280w`),
    );
    expect(image).toHaveAttribute('sizes', '(max-width: 639px) 104px, 128px');
    expect(image).toHaveAttribute('loading', 'lazy');
  });

  it('solicita imagem proporcional à variante compacta de destaque', () => {
    const { container } = render(<ProductCard {...baseProps} variant="featured" />);

    expect(container.querySelector('img')).toHaveAttribute(
      'sizes',
      '(max-width: 639px) 48vw, 13.5rem',
    );
  });

  it('tenta de novo e só então apresenta fallback quando a imagem falha', () => {
    vi.useFakeTimers();
    try {
      const { container } = render(<ProductCard {...baseProps} />);

      // Falha passageira (ex.: 503): a imagem é remontada após 1 s e depois 3 s.
      fireEvent.error(container.querySelector('img')!);
      expect(container.querySelector('.storefront-product-image-frame')).not.toHaveClass(
        'is-error',
      );
      act(() => {
        vi.advanceTimersByTime(1_000);
      });
      fireEvent.error(container.querySelector('img')!);
      act(() => {
        vi.advanceTimersByTime(3_000);
      });
      fireEvent.error(container.querySelector('img')!);
      assertImageFallback(container);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a segunda tentativa recupera a imagem sem mostrar o fallback', () => {
    vi.useFakeTimers();
    try {
      const { container } = render(<ProductCard {...baseProps} />);
      fireEvent.error(container.querySelector('img')!);
      act(() => {
        vi.advanceTimersByTime(1_000);
      });
      fireEvent.load(container.querySelector('img')!);
      expect(container.querySelector('.storefront-product-image-frame')).toHaveClass('is-loaded');
    } finally {
      vi.useRealTimers();
    }
  });

  function assertImageFallback(container: HTMLElement) {
    expect(container.querySelector('img')).toBeNull();
    expect(
      container.querySelector('[aria-label="Imagem indisponível para Burger da casa"]'),
    ).toHaveClass('storefront-product-image-frame', 'is-error');
    // Monograma neutro no lugar do ícone de imagem quebrada.
    expect(container.querySelector('.storefront-product-image-monogram')).toHaveTextContent('B');
    expect(screen.queryByText('Imagem indisponível')).not.toBeInTheDocument();
  }

  it('transita para is-loaded quando o next/image dispara onLoad', async () => {
    const { container } = render(<ProductCard {...baseProps} />);

    const image = container.querySelector('img')!;
    fireEvent.load(image);

    await waitFor(() => {
      expect(container.querySelector('.storefront-product-image-frame')).toHaveClass('is-loaded');
    });
    expect(container.querySelector('.storefront-product-image-placeholder')).toBeNull();
  });

  it('explica o estado sem imagem sem remover o produto do catálogo', () => {
    const { container } = render(
      <ProductCard {...baseProps} imageUrl={null} imageAssetId={null} />,
    );

    expect(container.querySelector('.storefront-product-image-frame')).toHaveClass('is-missing');
    expect(container.querySelector('.storefront-product-image-monogram')).toHaveTextContent('B');
    expect(screen.queryByText('Sem imagem')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ver produto: Burger da casa' })).toBeEnabled();
  });

  it('preserva URL legada no src e não adiciona pipeline de transformação', () => {
    const { container } = render(<ProductCard {...baseProps} imageAssetId={null} />);

    const image = container.querySelector('img');
    expect(image).not.toBeNull();
    expect(image).toHaveAttribute('src', '/imagem-legada.jpg');
    expect(image).toHaveAttribute('srcset');
    expect(image!.getAttribute('srcset')).not.toContain('/api/store-assets/');
  });

  it('permite favoritar e desfavoritar com estado acessível', () => {
    const onFavoriteToggle = vi.fn();
    const originalVibrate = Object.getOwnPropertyDescriptor(navigator, 'vibrate');
    const vibrate = vi.fn();
    Object.defineProperty(navigator, 'vibrate', { configurable: true, value: vibrate });

    const { rerender } = render(
      <ProductCard {...baseProps} isFavorite={false} onFavoriteToggle={onFavoriteToggle} />,
    );

    const favorite = screen.getByRole('button', { name: 'Favoritar Burger da casa' });
    expect(favorite).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(favorite);
    expect(onFavoriteToggle).toHaveBeenCalledOnce();
    expect(vibrate).toHaveBeenCalledWith(12);
    expect(favorite).toHaveClass('is-pulsing');

    rerender(<ProductCard {...baseProps} isFavorite onFavoriteToggle={onFavoriteToggle} />);
    expect(
      screen.getByRole('button', { name: 'Remover Burger da casa dos favoritos' }),
    ).toHaveAttribute('aria-pressed', 'true');

    if (originalVibrate) {
      Object.defineProperty(navigator, 'vibrate', originalVibrate);
    } else {
      Reflect.deleteProperty(navigator, 'vibrate');
    }
  });

  it('mantém o favorito acionável quando o produto está esgotado', () => {
    render(<ProductCard {...baseProps} isSoldOut isFavorite onFavoriteToggle={vi.fn()} />);

    expect(
      screen.getByRole('button', { name: 'Remover Burger da casa dos favoritos' }),
    ).toBeEnabled();
  });
});

describe('botão "+" do produto', () => {
  it('sem opções adiciona direto e diz isso ao leitor de tela', () => {
    const onClick = vi.fn();
    const onQuickAdd = vi.fn();
    render(<ProductCard {...baseProps} onClick={onClick} onQuickAdd={onQuickAdd} />);

    fireEvent.click(screen.getByRole('button', { name: 'Adicionar Burger da casa à sacola' }));
    expect(onQuickAdd).toHaveBeenCalledTimes(1);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('com opções continua abrindo os detalhes', () => {
    const onClick = vi.fn();
    render(<ProductCard {...baseProps} onClick={onClick} />);

    fireEvent.click(screen.getByRole('button', { name: 'Ver opções de Burger da casa' }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('mostra "+" só quando adiciona direto e "Opções" quando abre a escolha', () => {
    const { rerender } = render(<ProductCard {...baseProps} onQuickAdd={vi.fn()} />);
    const quickAdd = screen.getByRole('button', { name: 'Adicionar Burger da casa à sacola' });
    expect(quickAdd).not.toHaveClass('is-options');
    expect(quickAdd).not.toHaveTextContent('Opções');

    rerender(<ProductCard {...baseProps} />);
    const options = screen.getByRole('button', { name: 'Ver opções de Burger da casa' });
    expect(options).toHaveClass('is-options');
    expect(options).toHaveTextContent('Opções');
  });
});

describe('selos do produto', () => {
  it('produto esgotado não mostra selo, só o aviso "Esgotado"', () => {
    render(<ProductCard {...baseProps} isSoldOut isFeatured highlight="BEST_SELLER" />);
    expect(screen.getByText('Esgotado')).toBeInTheDocument();
    expect(screen.queryByText('Mais pedido')).not.toBeInTheDocument();
    expect(screen.queryByText('Destaque')).not.toBeInTheDocument();
  });

  it('na vitrine Destaques o card não repete o selo "Destaque"', () => {
    render(<ProductCard {...baseProps} isFeatured variant="featured" />);
    expect(screen.queryByText('Destaque')).not.toBeInTheDocument();
  });

  it('"Mais pedido" tem prioridade sobre "Destaque", que tem prioridade sobre "Novo"', () => {
    const { rerender } = render(<ProductCard {...baseProps} isFeatured highlight="BEST_SELLER" />);
    expect(screen.getByText('Mais pedido')).toBeInTheDocument();
    expect(screen.queryByText('Destaque')).not.toBeInTheDocument();

    rerender(<ProductCard {...baseProps} isFeatured highlight="NEW" />);
    expect(screen.getByText('Destaque')).toBeInTheDocument();
    expect(screen.queryByText('Novo')).not.toBeInTheDocument();

    rerender(<ProductCard {...baseProps} highlight="NEW" />);
    expect(screen.getByText('Novo')).toBeInTheDocument();

    rerender(<ProductCard {...baseProps} highlight="NEW" showBadges={false} />);
    expect(screen.queryByText('Novo')).not.toBeInTheDocument();
  });
});
