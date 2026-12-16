import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import {
  FirstOrderCelebration,
  isFirstStoreOrder,
  markFirstOrderCelebrated,
  wasFirstOrderCelebrated,
} from '@/components/dashboard/first-order-celebration';

describe('comemoração do primeiro pedido', () => {
  it('reconhece o pedido #1 e lembra que já comemorou, por loja', () => {
    const values = new Map<string, string>();
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => void values.set(key, value),
      },
    });

    expect(isFirstStoreOrder(1)).toBe(true);
    expect(isFirstStoreOrder(2)).toBe(false);
    expect(wasFirstOrderCelebrated('store-first-a')).toBe(false);
    markFirstOrderCelebrated('store-first-a');
    expect(wasFirstOrderCelebrated('store-first-a')).toBe(true);
    expect(wasFirstOrderCelebrated('store-first-b')).toBe(false);
  });

  it('mostra a dica e abre o pedido', () => {
    const onOpenOrder = vi.fn();
    render(<FirstOrderCelebration open onOpenOrder={onOpenOrder} onClose={vi.fn()} />);

    expect(screen.getByRole('dialog', { name: 'Seu primeiro pedido chegou!' })).toBeVisible();
    expect(screen.getByText('Aceitar pedido')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ver o pedido' }));
    expect(onOpenOrder).toHaveBeenCalledOnce();
  });
});
