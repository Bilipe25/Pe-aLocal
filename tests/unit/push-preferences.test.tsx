import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { StorePushSubscriptionProvider } from '@/components/dashboard/store-push-subscription';
import { DEFAULT_PUSH_PREFERENCES, PUSH_CATEGORIES } from '@/domain/notifications/push';
import { PushDeviceCard } from '@/features/notifications/components/push-device-card';
import { PushPreferencesForm } from '@/features/notifications/components/push-preferences';

const mocks = vi.hoisted(() => ({ save: vi.fn(), error: vi.fn(), requestPermission: vi.fn() }));
vi.mock('@/features/notifications/actions', () => ({ savePushPreferenceAction: mocks.save }));
vi.mock('sonner', () => ({ toast: { error: mocks.error } }));

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Safari/604.1';

function setDevice({
  userAgent,
  permission = 'default',
}: { userAgent?: string; permission?: string } = {}) {
  if (userAgent) vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(userAgent);
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: {
      ready: Promise.resolve({
        pushManager: { getSubscription: vi.fn().mockResolvedValue(null) },
      }),
    },
  });
  vi.stubGlobal('PushManager', class PushManager {});
  vi.stubGlobal('Notification', { permission, requestPermission: mocks.requestPermission });
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
}
const showCard = () =>
  render(
    <StorePushSubscriptionProvider publicVapidKey="vapid-public-key">
      <PushDeviceCard storeName="Burger do Zé" />
    </StorePushSubscriptionProvider>,
  );

describe('Avisos no celular', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.save.mockResolvedValue({ success: true, data: undefined });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('só pede permissão depois do toque em Ativar e mostra quando foi negada', async () => {
    setDevice();
    mocks.requestPermission.mockResolvedValue('denied');
    showCard();
    const activate = await screen.findByRole('button', { name: 'Ativar' });
    expect(screen.getByText(/O navegador vai pedir a sua permissão/)).toBeInTheDocument();
    expect(mocks.requestPermission).not.toHaveBeenCalled();
    fireEvent.click(activate);
    expect(await screen.findByText('Avisos bloqueados neste navegador')).toBeInTheDocument();
    expect(mocks.requestPermission).toHaveBeenCalledOnce();
    expect(screen.queryByRole('button', { name: 'Ativar' })).toBeNull();
  });

  it('no iPhone sem o painel instalado, ensina a instalar em vez de pedir permissão', async () => {
    setDevice({ userAgent: IPHONE });
    showCard();
    expect(await screen.findByText('Falta instalar o painel neste iPhone')).toBeInTheDocument();
    expect(screen.getByText('Adicionar à Tela de Início')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('sem o push ligado no ambiente, diz que ainda não está disponível', () => {
    render(<PushDeviceCard storeName="Burger do Zé" />);
    expect(screen.getByText('Avisos no celular ainda não disponíveis')).toBeInTheDocument();
  });

  it('começa com avaliações e novidades desligadas e pedido novo sem chave', () => {
    render(
      <PushPreferencesForm
        initial={DEFAULT_PUSH_PREFERENCES}
        categories={[...PUSH_CATEGORIES]}
        hasOperationAlerts
      />,
    );
    const state = screen
      .getAllByRole('switch')
      .map((item) => [item.getAttribute('aria-label'), item.getAttribute('aria-checked')]);
    expect(state).toEqual([
      ['Problema na entrega', 'true'],
      ['Pix para confirmar', 'true'],
      ['Faturas', 'true'],
      ['Avaliações', 'false'],
      ['Novidades do Pratoca', 'false'],
      ['Silenciar com a loja fechada', 'true'],
    ]);
    expect(screen.getByText('Sempre')).toBeInTheDocument();
  });

  it('atendente não vê Faturas nem Novidades; se não salvar, a chave volta', async () => {
    mocks.save.mockRejectedValue(new Error('rede'));
    render(
      <PushPreferencesForm
        initial={DEFAULT_PUSH_PREFERENCES}
        categories={['delivery', 'payment', 'reviews']}
        hasOperationAlerts={false}
      />,
    );
    expect(screen.queryByText('Faturas')).toBeNull();
    expect(screen.queryByText(/Impressora parada/)).toBeNull();
    const payment = screen.getByRole('switch', { name: 'Pix para confirmar' });
    fireEvent.click(payment);
    expect(mocks.save).toHaveBeenCalledWith({ key: 'payment', enabled: false });
    await waitFor(() => expect(mocks.error).toHaveBeenCalledOnce());
    expect(payment).toBeChecked();
  });
});
