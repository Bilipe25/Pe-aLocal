import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { MoreMenu, MoreMenuContext, type MoreMenuData } from '@/components/dashboard/more-menu';
import { panelNavItems, type PanelNavAccess } from '@/components/dashboard/panel-nav';

vi.mock('next/navigation', () => ({
  usePathname: () => '/dashboard/more',
  useRouter: () => ({ prefetch: vi.fn() }),
}));
vi.mock('@/features/stores/actions', () => ({ selectStoreAction: vi.fn() }));

const store = {
  id: 'loja-1',
  name: 'Burger do Zé',
  slug: 'burger-do-ze',
  status: 'OPEN' as const,
  isActive: true,
};
const everything: PanelNavAccess = {
  canOperatePos: true,
  canViewKds: true,
  canViewDiningRoom: true,
  canCloseDay: true,
  canViewOffers: true,
  canViewCoupons: true,
  canViewLoyalty: true,
  canViewCustomers: true,
  canViewReports: true,
  canUseAssistant: true,
};

function renderMenu(access: PanelNavAccess, data: Partial<MoreMenuData> = {}) {
  return render(
    <MoreMenuContext
      value={{
        items: panelNavItems(store.id, access),
        stores: [store],
        activeStore: store,
        activeStoreUrl: 'https://pedido.local/burger-do-ze',
        storeStatus: null,
        userName: 'Zé Lima',
        roleLabel: 'Proprietário',
        hasDeviceAlerts: true,
        ...data,
      }}
    >
      <MoreMenu />
    </MoreMenuContext>,
  );
}

const tiles = (group: string) =>
  within(screen.getByRole('region', { name: group }))
    .getAllByRole('link')
    .map((link) => link.textContent);

describe('página Mais', () => {
  it('mostra os grupos sem repetir o que já está na barra de baixo', () => {
    renderMenu(everything);

    expect(tiles('Operação')).toEqual(['Cozinha', 'Salão', 'Fechamento']);
    expect(tiles('Vender mais')).toEqual(['Ofertas', 'Cupons', 'Fidelidade']);
    expect(tiles('Gestão')).toEqual(['Clientes', 'Relatórios', 'Assistente']);
    for (const name of ['Visão geral', 'Pedidos', 'PDV', 'Produtos', 'Categorias']) {
      expect(screen.queryByRole('link', { name })).toBeNull();
    }
    const list = within(screen.getByRole('navigation', { name: 'Loja e aparelho' }));
    expect(list.getByRole('link', { name: 'Minha loja' })).toHaveAttribute(
      'href',
      '/dashboard/stores/loja-1',
    );
    expect(list.getByRole('link', { name: /Ver cardápio/ })).toHaveAttribute(
      'href',
      'https://pedido.local/burger-do-ze',
    );
    expect(list.getByRole('link', { name: 'Avisos neste aparelho' })).toHaveAttribute(
      'href',
      '/dashboard/notifications/settings',
    );
    // Só aparecem quando fazem sentido.
    expect(list.queryByRole('button', { name: 'Instalar o aplicativo' })).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'Unidade ativa' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Sair' })).toBeInTheDocument();
  });

  it('some com o grupo vazio e com o que o papel não pode abrir', () => {
    renderMenu({ canViewKds: true }, { hasDeviceAlerts: false });

    expect(tiles('Operação')).toEqual(['Cozinha']);
    expect(screen.queryByText('Vender mais')).toBeNull();
    expect(screen.queryByText('Gestão')).toBeNull();
    expect(screen.queryByText('Avisos neste aparelho')).toBeNull();
  });

  it('mostra o cadeado do dono e troca de loja quando há mais de uma', () => {
    renderMenu(
      { lockedNav: { offers: 'Pro', diningRoom: 'Pro' } },
      { stores: [store, { ...store, id: 'loja-2', name: 'Praia' }] },
    );

    expect(screen.getByRole('link', { name: /Ofertas.*disponível no plano Pro/ })).toHaveAttribute(
      'href',
      '/dashboard/offers',
    );
    expect(screen.getByRole('link', { name: /Salão.*disponível no plano Pro/ })).toHaveAttribute(
      'href',
      '/dashboard/plan',
    );
    expect(screen.getByRole('combobox', { name: 'Unidade ativa' })).toHaveValue('loja-1');
  });
});
