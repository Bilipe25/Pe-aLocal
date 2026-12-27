import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useEffect, type ComponentProps } from 'react';

import { DashboardShell } from '@/components/dashboard/dashboard-shell';
import {
  DashboardOperationsProvider,
  useDashboardOperations,
} from '@/components/dashboard/dashboard-operations-context';

const mocks = vi.hoisted(() => ({
  pathname: '/dashboard/orders',
  newOrders: 0,
}));

vi.mock('next/navigation', () => ({
  usePathname: () => mocks.pathname,
  useRouter: () => ({ refresh: vi.fn() }),
}));

vi.mock('@/features/stores/actions', () => ({
  selectStoreAction: vi.fn(),
  toggleStoreStatusAction: vi.fn(),
}));

vi.mock('@/features/orders/query-client', () => ({
  runOrderQuery: async () => ({ success: true, data: mocks.newOrders }),
}));

const store = {
  id: '00000000-0000-0000-0000-000000000001',
  name: 'Burger do Zé — Centro',
  slug: 'burger-do-ze',
  status: 'OPEN' as const,
  isActive: true,
};

function renderShell(props: Partial<ComponentProps<typeof DashboardShell>> = {}) {
  return render(
    <DashboardShell
      userName="Rafael Lima"
      tenantRole="OWNER"
      stores={[store]}
      activeStore={store}
      canViewCoupons
      {...props}
    >
      <p>Conteúdo operacional</p>
    </DashboardShell>,
  );
}

function RegisteredShell({
  onRefresh,
  onToggleSound,
  onOpenLatestOrder,
  onOpenFilters,
}: {
  onRefresh: () => void;
  onToggleSound: () => void;
  onOpenLatestOrder: () => void;
  onOpenFilters: () => void;
}) {
  const { register, search } = useDashboardOperations();
  useEffect(() => {
    register({
      realtimeState: 'degraded',
      recentOrderCount: 2,
      activeFilterCount: 2,
      filtersOpen: false,
      isRefreshing: false,
      soundEnabled: false,
      soundActivating: false,
      onRefresh,
      onToggleSound,
      onOpenLatestOrder,
      onOpenFilters,
    });
  }, [onOpenFilters, onOpenLatestOrder, onRefresh, onToggleSound, register]);

  return (
    <DashboardShell
      userName="Rafael Lima"
      tenantRole="OWNER"
      stores={[store]}
      activeStore={store}
      canViewCoupons
    >
      <p>Conteúdo operacional</p>
      <output data-testid="dashboard-search-value">{search}</output>
    </DashboardShell>
  );
}

/** O menu do computador; o do tablet e a barra do celular repetem alguns itens. */
const sidebar = () =>
  within(screen.getByRole('navigation', { name: 'Navegação do estabelecimento' }));
const rail = () => within(screen.getByRole('navigation', { name: 'Menu do painel' }));

describe('shell operacional do painel do tenant', () => {
  beforeEach(() => {
    mocks.pathname = '/dashboard/orders';
    vi.clearAllMocks();
  });

  it('expõe somente a navegação real e identifica a Central de pedidos', () => {
    renderShell();

    expect(sidebar().getByRole('link', { name: 'Pedidos' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(screen.queryByRole('link', { name: 'Clientes' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Relatórios' })).not.toBeInTheDocument();
  });

  it('expõe a Cozinha somente quando a loja possui o entitlement', () => {
    const { rerender } = render(
      <DashboardShell
        userName="Rafael Lima"
        tenantRole="OWNER"
        stores={[store]}
        activeStore={store}
      >
        <p>Painel</p>
      </DashboardShell>,
    );
    expect(screen.queryByRole('link', { name: 'Cozinha' })).not.toBeInTheDocument();

    rerender(
      <DashboardShell
        userName="Rafael Lima"
        tenantRole="OWNER"
        stores={[store]}
        activeStore={store}
        canViewKds
      >
        <p>Painel</p>
      </DashboardShell>,
    );
    expect(sidebar().getByRole('link', { name: 'Cozinha' })).toBeInTheDocument();
    expect(rail().getByRole('link', { name: 'Cozinha' })).toBeInTheDocument();
  });

  it('mostra recurso de outro plano com cadeado e o plano que libera', () => {
    render(
      <DashboardShell
        userName="Rafael Lima"
        tenantRole="OWNER"
        stores={[store]}
        activeStore={store}
        lockedNav={{ kds: 'Profissional', diningRoom: 'Profissional' }}
      >
        <p>Painel</p>
      </DashboardShell>,
    );
    const kitchen = sidebar().getByRole('link', {
      name: /Cozinha.*Disponível no plano.*Profissional/,
    });
    expect(kitchen).toHaveAttribute('href', '/dashboard/kds');
    // O Salão não tem tela própria de "fora do plano": leva à página de planos.
    expect(sidebar().getByRole('link', { name: /Salão/ })).toHaveAttribute(
      'href',
      '/dashboard/plan',
    );
  });

  it('expõe Relatórios somente quando acesso avançado já foi autorizado', () => {
    const { rerender } = render(
      <DashboardShell
        userName="Rafael Lima"
        tenantRole="OWNER"
        stores={[store]}
        activeStore={store}
      >
        <p>Painel</p>
      </DashboardShell>,
    );
    expect(screen.queryByRole('link', { name: 'Relatórios' })).not.toBeInTheDocument();

    rerender(
      <DashboardShell
        userName="Rafael Lima"
        tenantRole="OWNER"
        stores={[store]}
        activeStore={store}
        canViewReports
      >
        <p>Painel</p>
      </DashboardShell>,
    );
    expect(screen.getAllByRole('link', { name: 'Relatórios' })).toHaveLength(1);
  });

  it('expõe Fechamento somente para quem pode fechar, em loja com a chave ligada', () => {
    const { unmount } = renderShell();
    expect(screen.queryByRole('link', { name: 'Fechamento' })).toBeNull();
    unmount();
    render(
      <DashboardShell
        userName="Rafael Lima"
        tenantRole="OWNER"
        stores={[store]}
        activeStore={store}
        canCloseDay
      >
        <p>Conteúdo operacional</p>
      </DashboardShell>,
    );
    expect(screen.getAllByRole('link', { name: 'Fechamento' })[0]).toHaveAttribute(
      'href',
      '/dashboard/closing',
    );
  });

  it('remove o chrome administrativo dentro da estação da cozinha', () => {
    mocks.pathname = '/dashboard/kds';
    const { container } = render(
      <DashboardShell
        userName="Rafael Lima"
        tenantRole="OWNER"
        stores={[store]}
        activeStore={store}
        canViewKds
      >
        <p>Tela operacional do KDS</p>
      </DashboardShell>,
    );

    expect(container.querySelector('.kds-dashboard-shell')).toBeInTheDocument();
    expect(container.querySelector('aside')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Abrir menu do painel/ })).not.toBeInTheDocument();
  });

  it('mantem a Central em fluxo natural com a sidebar fixa', () => {
    const { container, rerender } = renderShell();
    expect(container.querySelector('main')).not.toHaveClass('max-w-7xl');
    expect(container.querySelector('.dashboard-shell')).not.toHaveClass('xl:fixed');
    expect(container.querySelector('main')).not.toHaveClass('xl:overflow-hidden');
    expect(container.querySelector('main')).not.toHaveClass('xl:overflow-clip');
    expect(container.querySelector('aside')).toHaveClass('sticky', 'top-0', 'h-dvh');

    mocks.pathname = '/dashboard/catalog';
    rerender(
      <DashboardShell
        userName="Rafael Lima"
        tenantRole="OWNER"
        stores={[store]}
        activeStore={store}
      >
        <p>Catálogo</p>
      </DashboardShell>,
    );

    expect(container.querySelector('main')).toHaveClass('max-w-7xl');
    expect(container.querySelector('.dashboard-shell')).not.toHaveClass('xl:fixed');
    expect(container.querySelector('main')).not.toHaveClass('xl:overflow-clip');
  });

  it('mostra iniciais e o papel real em um menu de conta acessível', () => {
    renderShell();

    const accountTrigger = screen.getByRole('button', {
      name: 'Abrir menu da conta de Rafael Lima, Proprietário',
    });
    expect(accountTrigger).not.toHaveAttribute('aria-haspopup');
    expect(screen.getByText('RL')).toBeInTheDocument();

    fireEvent.click(accountTrigger);
    expect(screen.getByRole('group', { name: 'Ações da conta' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sair da conta' })).toHaveFocus();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('group', { name: 'Ações da conta' })).not.toBeInTheDocument();
    expect(accountTrigger).toHaveFocus();
  });

  it('mantém busca, filtros, som e atualização da Central logo abaixo do topo', async () => {
    const onRefresh = vi.fn();
    const onToggleSound = vi.fn();
    const onOpenLatestOrder = vi.fn();
    const onOpenFilters = vi.fn();
    render(
      <DashboardOperationsProvider>
        <RegisteredShell
          onRefresh={onRefresh}
          onToggleSound={onToggleSound}
          onOpenLatestOrder={onOpenLatestOrder}
          onOpenFilters={onOpenFilters}
        />
      </DashboardOperationsProvider>,
    );

    fireEvent.click(
      screen.getByRole('button', { name: 'Abrir filtros avançados, 2 filtros ativos' }),
    );
    const controls = within(screen.getByRole('toolbar', { name: 'Controles dos pedidos' }));
    const soundButton = controls.getByRole('button', { name: 'Ativar som de novos pedidos' });
    await waitFor(() => expect(soundButton).toBeEnabled());
    fireEvent.click(soundButton);
    fireEvent.click(controls.getByRole('button', { name: 'Atualizar pedidos. Conexão degradada' }));

    expect(onToggleSound).toHaveBeenCalledOnce();
    expect(onRefresh).toHaveBeenCalledOnce();
    expect(onOpenFilters).toHaveBeenCalledOnce();
  });

  it('abre a busca pela topbar compacta e compartilha o estado sem manter o campo na página', async () => {
    render(
      <DashboardOperationsProvider>
        <RegisteredShell
          onRefresh={vi.fn()}
          onToggleSound={vi.fn()}
          onOpenLatestOrder={vi.fn()}
          onOpenFilters={vi.fn()}
        />
      </DashboardOperationsProvider>,
    );

    const trigger = screen.getByRole('button', { name: 'Buscar pedidos' });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(document.querySelectorAll('input[type="search"]')).toHaveLength(1);

    fireEvent.click(trigger);
    const dialog = screen.getByRole('dialog', { name: 'Buscar pedidos' });
    const input = within(dialog).getByRole('searchbox', { name: 'Buscar pedidos' });
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(dialog).toHaveAttribute('id', trigger.getAttribute('aria-controls'));
    expect(input).toHaveFocus();
    expect(document.querySelectorAll('input[type="search"]')).toHaveLength(2);

    fireEvent.change(input, { target: { value: 'Mariana' } });
    expect(screen.getByTestId('dashboard-search-value')).toHaveTextContent('Mariana');
    expect(document.getElementById('orders-desktop-search-input')).toHaveValue('Mariana');

    fireEvent.click(within(dialog).getByRole('button', { name: 'Limpar busca' }));
    expect(input).toHaveValue('');
    expect(input).toHaveFocus();

    fireEvent.change(input, { target: { value: 'Pedido 42' } });
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Buscar pedidos' })).not.toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: 'Abrir busca, busca ativa' })).toHaveFocus();
    expect(screen.getByTestId('dashboard-search-value')).toHaveTextContent('Pedido 42');
  });

  it('leva aos avisos deste aparelho pelo menu da conta', async () => {
    render(
      <DashboardShell
        userName="Rafael Lima"
        tenantRole="OWNER"
        stores={[store]}
        activeStore={store}
        hasDeviceAlerts
      >
        <p>Catálogo</p>
      </DashboardShell>,
    );

    const settings = { name: 'Avisos neste aparelho' };
    fireEvent.click(screen.getByRole('button', { name: /Abrir menu da conta/ }));
    expect(screen.getByRole('link', settings)).toHaveAttribute(
      'href',
      '/dashboard/notifications/settings',
    );
    expect(screen.queryByRole('button', { name: /Modo escuro/ })).toBeNull();
  });

  it('organiza o menu em grupos e leva Entrega para dentro de Minha loja', () => {
    renderShell({ canViewReports: true });

    expect(screen.getAllByText('Operação').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Catálogo').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Vender mais').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Gestão').length).toBeGreaterThan(0);
    expect(screen.getAllByRole('link', { name: 'Categorias' })[0]).toHaveAttribute(
      'href',
      '/dashboard/catalog/categories',
    );
    expect(screen.queryByRole('link', { name: 'Entrega' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Minha loja' })[0]).toHaveAttribute(
      'href',
      `/dashboard/stores/${store.id}`,
    );
  });

  it('tem barra inferior com Início, Pedidos, PDV, Catálogo e Mais, sem repetir no topo', () => {
    mocks.pathname = '/dashboard';
    renderShell({ canOperatePos: true });

    const links = within(screen.getByRole('navigation', { name: 'Atalhos do painel' }))
      .getAllByRole('link')
      .map((link) => [link.textContent, link.getAttribute('href')]);
    expect(links).toEqual([
      ['Início', '/dashboard'],
      ['Pedidos', '/dashboard/orders'],
      ['PDV', '/dashboard/pos'],
      ['Catálogo', '/dashboard/catalog'],
      ['Mais', '/dashboard/more'],
    ]);
    expect(rail().getByRole('link', { name: 'Início' })).toHaveAttribute('aria-current', 'page');
    // Uma loja só: o nome não tem seta nem abre nada.
    expect(screen.queryByRole('button', { name: /Abrir menu do painel/ })).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'Unidade ativa' })).toBeNull();
  });

  it('tira da barra o que a pessoa não pode abrir e mostra cadeado só no fora do plano', () => {
    mocks.pathname = '/dashboard';
    const { unmount } = renderShell({ canViewOrders: false });
    const names = () =>
      within(screen.getByRole('navigation', { name: 'Atalhos do painel' }))
        .getAllByRole('link')
        .map((link) => link.getAttribute('aria-label') ?? link.textContent);
    expect(names()).toEqual(['Início', 'Catálogo', 'Mais']);
    unmount();

    renderShell({ lockedNav: { pos: 'Pro' } });
    expect(names()).toEqual([
      'Início',
      'Pedidos',
      'PDV, disponível no plano Pro',
      'Catálogo',
      'Mais',
    ]);
  });

  it('troca de loja pelo nome no topo só com mais de uma loja', () => {
    mocks.pathname = '/dashboard';
    renderShell({ stores: [store, { ...store, id: 'loja-2', name: 'Burger do Zé — Praia' }] });

    expect(screen.getAllByRole('combobox', { name: 'Unidade ativa' })).toHaveLength(1);
    // No tablet e no computador, também pelo menu da conta.
    fireEvent.click(screen.getByRole('button', { name: /Abrir menu da conta/ }));
    const account = within(screen.getByRole('group', { name: 'Ações da conta' }));
    expect(account.getByRole('combobox', { name: 'Unidade ativa' })).toBeInTheDocument();
  });

  it('não sobrepõe a barra do PDV no celular', () => {
    mocks.pathname = '/dashboard/pos';
    renderShell({ canOperatePos: true });

    expect(screen.queryByRole('navigation', { name: 'Atalhos do painel' })).toBeNull();
    // No tablet, o PDV usa a tela inteira e tem uma saída com nome.
    expect(screen.queryByRole('navigation', { name: 'Menu do painel' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Sair do PDV' })).toHaveAttribute('href', '/dashboard');
  });

  it('abre o Mais ao lado do menu do tablet, fecha com Esc e devolve o foco', async () => {
    mocks.pathname = '/dashboard';
    renderShell({ canViewKds: true, canCloseDay: true });

    const more = rail().getByRole('button', { name: 'Mais' });
    fireEvent.click(more);
    const panel = within(await screen.findByRole('dialog', { name: 'Mais' }));
    // Cozinha já está no menu ao lado; Fechamento só existe aqui.
    expect(panel.queryByRole('link', { name: 'Cozinha' })).toBeNull();
    expect(panel.getByRole('link', { name: 'Fechamento do dia' })).toBeInTheDocument();
    expect(panel.getByRole('link', { name: 'Cupons' })).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Mais' })).toBeNull());
    expect(more).toHaveFocus();
  });

  it('guarda a oferta de instalação feita antes de abrir o menu da conta', () => {
    renderShell();
    const offer = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
      prompt: vi.fn(),
      userChoice: Promise.resolve({ outcome: 'dismissed' as const }),
    });
    fireEvent(window, offer);
    fireEvent.click(screen.getByRole('button', { name: /Abrir menu da conta/ }));
    expect(screen.getByRole('button', { name: 'Instalar o aplicativo' })).toBeInTheDocument();
    fireEvent(window, new Event('appinstalled'));
    expect(screen.queryByRole('button', { name: 'Instalar o aplicativo' })).toBeNull();
  });

  it('deixa Minha loja separada no menu do computador, sem repetir a loja no rodapé', () => {
    renderShell();
    const store = within(screen.getByRole('navigation', { name: 'Loja' }));
    expect(store.getByRole('link', { name: 'Minha loja' })).toBeInTheDocument();
    expect(sidebar().queryByRole('link', { name: 'Minha loja' })).toBeNull();
    expect(screen.queryByText('Painel do estabelecimento')).toBeNull();
    expect(screen.queryByLabelText(/Data e hora da loja/)).toBeNull();
  });

  it('mostra loja, status e pedidos novos no celular e marca Mais nas páginas do menu', async () => {
    mocks.pathname = '/dashboard/customers';
    mocks.newOrders = 3;
    render(
      <DashboardShell
        userName="Rafael Lima"
        tenantRole="OWNER"
        stores={[store]}
        activeStore={store}
        canViewOrders
        storeStatus={{
          storeId: store.id,
          status: 'OPEN',
          configurationVersion: 1,
          state: 'PAUSED',
          reason: 'Pedidos pausados pela loja.',
          canChange: true,
        }}
      >
        <p>Conteúdo</p>
      </DashboardShell>,
    );

    const bottomNav = screen.getByRole('navigation', { name: 'Atalhos do painel' });
    expect(
      await within(bottomNav).findByRole('link', { name: 'Pedidos, 3 pedidos novos' }),
    ).toBeInTheDocument();
    expect(within(bottomNav).getByRole('link', { name: 'Mais' })).toHaveClass('text-brand-700');

    fireEvent.click(screen.getByRole('button', { name: /Status da loja: Pausada/ }));
    const sheet = await screen.findByRole('dialog', { name: 'Status da loja' });
    expect(within(sheet).getByText('Pedidos pausados pela loja.')).toBeVisible();
    expect(within(sheet).getByRole('group', { name: 'Status da loja' })).toBeVisible();
    mocks.newOrders = 0;
  });
});
