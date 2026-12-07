import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { StoreShareCard } from '@/features/stores/components/store-share-card';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

describe('cartão de divulgação do cardápio', () => {
  const writeText = vi.fn();

  beforeEach(() => {
    writeText.mockReset().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
  });

  it('copia o link, abre o cardápio e mostra o QR Code', async () => {
    render(<StoreShareCard storeName="Burger do Zé" storeUrl="https://pedido.local/burger-do-ze" />);

    expect(screen.getByText('pedido.local/burger-do-ze')).toBeVisible();
    expect(screen.getByRole('link', { name: /Abrir/ })).toHaveAttribute(
      'href',
      'https://pedido.local/burger-do-ze',
    );

    fireEvent.click(screen.getByRole('button', { name: /Copiar/ }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('https://pedido.local/burger-do-ze'));
    expect(await screen.findByRole('button', { name: /Copiado/ })).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: /QR Code/ }));
    const qr = await screen.findByRole('img', { name: 'QR Code que abre pedido.local/burger-do-ze' });
    expect(qr.querySelector('svg')).not.toBeNull();
    expect(screen.getByRole('button', { name: /PNG/ })).toBeVisible();
  });
});
