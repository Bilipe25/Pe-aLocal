import fs from 'node:fs';

import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const push = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));

import { CartCheckoutLink } from '@/components/storefront/cart-checkout-link';

const page = (updating: boolean) => (
  <div className="storefront-theme" data-testid="theme">
    <CartCheckoutLink
      href="/loja/checkout"
      label="Continuar"
      hint="Retirada"
      amount="R$ 10,00"
      updating={updating}
    />
  </div>
);
const theme = () => screen.getByTestId('theme');

function finishAnimation(animationName: string) {
  const event = new Event('animationend', { bubbles: true });
  Object.defineProperty(event, 'animationName', { value: animationName });
  fireEvent(screen.getByRole('link'), event);
}

beforeEach(() => {
  vi.useFakeTimers();
  document.addEventListener('click', (event) => event.preventDefault());
});
afterEach(() => vi.useRealTimers());

describe('transição da sacola para o finalizar', () => {
  it('vale só para esta passagem e sai na primeira entrada', () => {
    render(page(false));
    expect(theme()).not.toHaveAttribute('data-from-cart');
    fireEvent.click(screen.getByRole('link'));
    expect(theme()).toHaveAttribute('data-from-cart');

    finishAnimation('outra-animacao');
    expect(theme()).toHaveAttribute('data-from-cart');
    finishAnimation('storefront-checkout-in');
    expect(theme()).not.toHaveAttribute('data-from-cart');
  });

  it('com o toque guardado, começa quando a página avança', () => {
    const { rerender } = render(page(true));
    fireEvent.click(screen.getByRole('link'));
    expect(theme()).not.toHaveAttribute('data-from-cart');
    rerender(page(false));
    expect(push).toHaveBeenCalledWith('/loja/checkout');
    expect(theme()).toHaveAttribute('data-from-cart');
  });

  it('sem animação no aparelho, a marca some sozinha', () => {
    render(page(false));
    fireEvent.click(screen.getByRole('link'));
    act(() => void vi.advanceTimersByTime(8_000));
    expect(theme()).not.toHaveAttribute('data-from-cart');
  });

  it('só anima para quem não pediu menos movimento', () => {
    const css = fs.readFileSync('src/app/storefront.css', 'utf8').replace(/\r\n/g, '\n');
    const start = css.indexOf('[data-from-cart]');
    const media = css.lastIndexOf('@media', start);
    expect(css.slice(media, start)).toContain('prefers-reduced-motion: no-preference');
    // A barra de envio não pode se mexer nem perder o rodapé.
    expect(css.slice(start, start + 400)).toContain(':not(.storefront-finish-bar)');
  });
});
