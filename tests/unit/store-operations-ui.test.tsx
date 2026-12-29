import { fireEvent, render, screen, within } from '@testing-library/react';
import { it, expect, vi } from 'vitest';
import { DiningTablesManager } from '@/features/dining-tables/dining-tables-manager';
import { resolveRouteSkeleton } from '@/components/dashboard/route-skeleton';
import { StoreSwitcher } from '@/components/dashboard/store-switcher';
import StorePage from '@/app/(dashboard)/dashboard/stores/[storeId]/page';

vi.mock('@/features/dining-tables/actions', () => ({}));
vi.mock('@/features/stores/actions', () => ({ selectStoreAction: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('@/lib/storefront/urls', () => ({ getStorefrontUrl: () => 'https://example.org/loja' }));
vi.mock('@/server/services/store-settings.service', () => ({ getStoreOverview: () => data }));

const store = {
  id: 'store-a',
  name: 'Loja A',
  status: 'OPEN' as const,
  isActive: true,
  slug: 'loja',
  configurationVersion: 1,
};
const data = {
  store,
  readiness: { issues: [], blockers: [], isReady: true },
  availability: { state: 'CLOSED_BY_SCHEDULE' as const, reason: 'Fora do expediente.' },
  schedulingEnabled: false,
  capabilities: { changeStatus: true, editHours: true, viewDiningTables: true },
  summary: { deliveryZoneCount: 2 },
  operations: { activeTables: 3 },
};

it('mantém os valores do lote ao informar uma mesa existente e permite corrigir o início', () => {
  render(
    <DiningTablesManager
      storeId={store.id}
      cardStore={{ name: store.name, logoUrl: null, color: null }}
      enabled
      canManage
      acceptsPayment
      siteOrigin="https://example.org"
      initialTables={[
        {
          id: 't1',
          label: 'Mesa 01',
          publicToken: 'abc',
          isActive: true,
          sortOrder: 1,
          version: 1,
          canDelete: false,
        },
      ]}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: /Criar mesas/ }));
  const start = screen.getByLabelText('Primeiro número');
  const quantity = screen.getByLabelText('Quantidade');
  fireEvent.change(quantity, { target: { value: '5' } });
  fireEvent.change(start, { target: { value: '1' } });
  expect(screen.getByRole('alert')).toHaveTextContent('Mesa 01 já existe');
  expect(start).toHaveValue(1);
  expect(start).toHaveAccessibleDescription(/Mesa 01 já existe/);
  expect(quantity).toHaveValue(5);
  expect(screen.getByRole('button', { name: 'Criar 5 mesas' })).toBeDisabled();
  fireEvent.change(start, { target: { value: '2' } });
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByRole('button', { name: 'Criar 5 mesas' })).toBeEnabled();
});

it.each([
  [false, 'Fechada agora'],
  [true, 'Somente agendamentos'],
] as const)(
  'alinha seletor e cartão fora do expediente com agendamento %s',
  async (schedulingEnabled, label) => {
    data.schedulingEnabled = schedulingEnabled;
    const page = await StorePage({ params: Promise.resolve({ storeId: store.id }) });
    render(
      <>
        <StoreSwitcher
          stores={[store]}
          activeStore={store}
          returnTo="/dashboard"
          effectiveStatus={{
            ...data.availability,
            storeId: store.id,
            configurationVersion: 1,
            status: store.status,
            canChange: true,
            schedulingEnabled,
          }}
        />
        {page}
      </>,
    );
    const selector = screen.getByRole('group', { name: 'Unidade ativa: Loja A, ' + label });
    const card = within(screen.getByRole('region', { name: 'Funcionamento da loja' })).getByRole(
      'heading',
      { name: label },
    );
    for (const el of [selector, card])
      expect(el.querySelector('span[aria-hidden]')).toHaveClass('bg-text-secondary');
    expect(screen.getByText('3 mesas ativas')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Gerenciar funcionamento' }));
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(screen.getByRole('radio', { name: /Seguir o horário da loja/ })).toBeChecked();
    expect(screen.getByRole('button', { name: 'Nada para mudar' })).toBeDisabled();
    expect(screen.getByRole('link', { name: 'Mudar horários' })).toBeVisible();
    fireEvent.click(screen.getByRole('radio', { name: /Pausar pedidos/ }));
    expect(screen.getByRole('dialog')).toHaveTextContent('A pausa não termina sozinha');
    expect(screen.getByRole('button', { name: 'Pausar pedidos' })).toBeEnabled();
    fireEvent.click(screen.getByRole('radio', { name: /Manter fechada/ }));
    expect(screen.getByRole('dialog')).toHaveTextContent('não abre no próximo horário');
    expect(screen.getByRole('button', { name: 'Manter a loja fechada' })).toBeEnabled();
  },
);

it('mantém o título da seção durante o carregamento da loja', () => {
  expect(resolveRouteSkeleton('/dashboard/stores/a')).toMatchObject({
    title: 'Minha loja',
    variant: 'store',
  });
  expect(resolveRouteSkeleton('/dashboard/stores/a/display')).toMatchObject({
    title: 'Dados exibidos no cardápio',
  });
});

it('não sugere criar mesas para quem só pode consultar', () => {
  render(
    <DiningTablesManager
      storeId={store.id}
      cardStore={{ name: store.name, logoUrl: null, color: null }}
      enabled
      canManage={false}
      acceptsPayment
      siteOrigin="https://example.org"
      initialTables={[]}
    />,
  );
  expect(screen.getByText('Nenhuma mesa cadastrada.')).toBeVisible();
  expect(screen.queryByText(/criar|crie/i)).toBeNull();
});
