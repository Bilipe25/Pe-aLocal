import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ useCustomerOrderTracking: vi.fn() }));

vi.mock('@/hooks/use-customer-order-tracking', () => ({
  useCustomerOrderTracking: mocks.useCustomerOrderTracking,
}));

import { CustomerOrderTracking } from '@/components/storefront/customer-order-tracking';

const pendingState = {
  orderNumber: 61,
  modality: 'DELIVERY' as const,
  status: 'PENDING' as const,
  paymentStatus: 'PENDING' as const,
  version: 0,
  statusChangedAt: '2026-12-07T12:00:00.000Z',
  updatedAt: '2026-12-07T12:00:00.000Z',
  estimate: null,
  cancellationMessage: null,
};

function renderTracking(storeWhatsapp: string | null, state = pendingState) {
  mocks.useCustomerOrderTracking.mockReturnValue({
    state,
    expired: false,
    connection: 'connected',
    lastSynchronizedAt: state.updatedAt,
    error: null,
    isRefreshing: false,
    refresh: vi.fn(),
  });
  return render(
    <CustomerOrderTracking
      publicToken="4da03571-bffd-45ef-8c44-20686c487838"
      storeSlug="burger-do-ze"
      channelName={`private-order-${'a'.repeat(64)}`}
      timeZone="America/Fortaleza"
      initialState={state}
      storeWhatsapp={storeWhatsapp}
      storeName="Burger do Zé"
    />,
  );
}

describe('aviso de pedido ainda não confirmado pela loja', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('depois de 10 minutos oferece falar com a loja no WhatsApp', () => {
    vi.setSystemTime(new Date('2026-12-07T12:11:00.000Z'));
    renderTracking('(11) 98765-4321');

    expect(screen.getByTestId('acceptance-delay-notice')).toHaveTextContent(
      'A loja ainda não confirmou seu pedido.',
    );
    const link = screen.getByRole('link', { name: /Falar com a loja no WhatsApp/ });
    expect(link).toHaveAttribute('target', '_blank');
    expect(decodeURIComponent(link.getAttribute('href') ?? '')).toBe(
      'https://wa.me/5511987654321?text=Olá! Fiz o pedido #0061 na Burger do Zé e ele ainda não foi confirmado.',
    );
  });

  it('sem WhatsApp cadastrado mostra só o aviso', () => {
    vi.setSystemTime(new Date('2026-12-07T12:11:00.000Z'));
    renderTracking(null);

    expect(screen.getByTestId('acceptance-delay-notice')).toHaveTextContent(
      'Se demorar, entre em contato com a loja.',
    );
    expect(screen.queryByRole('link', { name: /WhatsApp/ })).not.toBeInTheDocument();
  });

  it('não aparece antes de 10 minutos nem depois do aceite', () => {
    vi.setSystemTime(new Date('2026-12-07T12:05:00.000Z'));
    const { unmount } = renderTracking('(11) 98765-4321');
    expect(screen.queryByTestId('acceptance-delay-notice')).not.toBeInTheDocument();
    unmount();

    vi.setSystemTime(new Date('2026-12-07T12:30:00.000Z'));
    renderTracking('(11) 98765-4321', { ...pendingState, status: 'CONFIRMED' as 'PENDING' });
    expect(screen.queryByTestId('acceptance-delay-notice')).not.toBeInTheDocument();
  });
});
