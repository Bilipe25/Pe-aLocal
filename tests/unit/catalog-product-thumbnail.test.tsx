import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { CatalogProductThumbnail } from '@/features/catalog/components/catalog-product-thumbnail';

const assetId = '00875f40-bfde-4b62-8db0-d501c678650e';

function image(container: HTMLElement) {
  return container.querySelector('img');
}

describe('miniatura do catálogo', () => {
  afterEach(() => vi.useRealTimers());

  it('mostra carregamento (sem o ícone de "sem imagem") até a foto chegar', () => {
    const { container } = render(
      <CatalogProductThumbnail name="X-Bacon" imageUrl={null} imageAssetId={assetId} />,
    );
    const frame = screen.getByTitle('Miniatura de X-Bacon');
    expect(frame).toHaveClass('animate-pulse');
    expect(frame.querySelector('svg')).toBeNull();
    expect(image(container)).toHaveClass('opacity-0');

    fireEvent.load(image(container)!);
    expect(image(container)).toHaveClass('opacity-100');
    expect(frame).not.toHaveClass('animate-pulse');
  });

  it('tenta de novo uma vez depois de uma falha e só então desiste', () => {
    vi.useFakeTimers();
    const { container } = render(
      <CatalogProductThumbnail name="X-Bacon" imageUrl={null} imageAssetId={assetId} />,
    );
    expect(image(container)?.getAttribute('src')).toBe(`/api/tenant/assets/${assetId}?width=192`);

    fireEvent.error(image(container)!);
    act(() => vi.advanceTimersByTime(1500));
    expect(image(container)?.getAttribute('src')).toBe(
      `/api/tenant/assets/${assetId}?width=192&tentativa=1`,
    );

    fireEvent.error(image(container)!);
    expect(image(container)).toBeNull();
    expect(screen.getByTitle('X-Bacon está sem imagem').querySelector('svg')).not.toBeNull();
  });

  it('produto sem foto mostra o ícone direto', () => {
    render(<CatalogProductThumbnail name="Água" imageUrl={null} imageAssetId={null} />);
    const frame = screen.getByTitle('Água está sem imagem');
    expect(frame.querySelector('svg')).not.toBeNull();
    expect(frame).not.toHaveClass('animate-pulse');
  });
});
