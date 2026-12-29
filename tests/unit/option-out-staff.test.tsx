import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { ProductDialog } from '@/features/pos/components/product-dialog';
import { AddItemsScreen } from '@/features/waiter/components/add-items-screen';
import type { DraftLine } from '@/features/waiter/device-orders';
import type { WaiterProduct } from '@/types/waiter';

const waiter = vi.hoisted(() => ({ products: [] as unknown[], state: { drafts: {}, queue: [] } }));
vi.mock('@/features/waiter/client', () => ({
  callWaiter: vi.fn(async () => ({
    success: true,
    data: { categories: [], products: waiter.products, offers: [], topProductIds: [] },
  })),
}));
vi.mock('@/features/waiter/waiter-context', async (importOriginal) => {
  const { useSyncExternalStore } = await import('react');
  let state = waiter.state;
  const listeners = new Set<() => void>();
  const device = {
    read: () => state,
    subscribe: (listener: () => void) => (
      listeners.add(listener),
      () => listeners.delete(listener)
    ),
    update: (change: (current: typeof state) => typeof state) => {
      state = change(state);
      listeners.forEach((listener) => listener());
    },
  };
  Object.assign(waiter, { device });
  return {
    ...(await importOriginal<typeof import('@/features/waiter/waiter-context')>()),
    useWaiter: () => ({ storeId: 'store-1', device, flush: vi.fn() }),
    useDeviceOrders: () => useSyncExternalStore(device.subscribe, device.read),
    useOnline: () => true,
  };
});

const option = (id: string, name: string, price: number, outToday = false) => ({
  id,
  name,
  price,
  outToday,
  maxFlavors: null,
  sizePrices: [],
});
const product = (overrides: Record<string, unknown> = {}, group: Record<string, unknown> = {}) =>
  ({
    id: 'burger',
    name: 'X-Burger',
    basePrice: 2_000,
    isAvailable: true,
    isSoldOut: false,
    allowNotes: true,
    categoryId: 'c1',
    imageUrl: null,
    optionGroups: [
      {
        id: 'g1',
        title: 'Adicionais',
        kind: 'STANDARD',
        pricingMode: 'SUM',
        isRequired: false,
        isMultiple: true,
        minSelections: 0,
        maxSelections: 3,
        options: [option('bacon', 'Bacon', 400, true), option('egg', 'Ovo', 200)],
        ...group,
      },
    ],
    ...overrides,
  }) as unknown as WaiterProduct;

const line: DraftLine = {
  lineId: 'l1',
  productId: 'burger',
  quantity: 2,
  notes: '',
  optionIds: ['bacon', 'egg'],
  label: 'X-Burger',
  details: ['Bacon', 'Ovo'],
  displayPrice: 2_600,
};

it('PDV e garçom: o adicional aparece apagado, "Acabou hoje", e não dá para marcar', () => {
  render(<ProductDialog product={product()} open onOpenChange={vi.fn()} onAdd={vi.fn()} />);
  const bacon = screen.getByRole('checkbox', { name: /Bacon/ });
  expect(bacon).toBeDisabled();
  expect(bacon.closest('label')).toHaveTextContent('Acabou hoje');
  expect(screen.getByRole('checkbox', { name: /Ovo/ })).toBeEnabled();
});

it('ao editar um item, o adicional que acabou não volta marcado', () => {
  const onAdd = vi.fn();
  render(
    <ProductDialog
      product={product()}
      initialLine={{ ...line, kind: 'PRODUCT' }}
      open
      onOpenChange={vi.fn()}
      onAdd={onAdd}
    />,
  );
  expect(screen.getByRole('checkbox', { name: /Bacon/ })).not.toBeChecked();
  fireEvent.click(screen.getByRole('button', { name: /Salvar|Adicionar|Atualizar/ }));
  expect(onAdd).toHaveBeenCalledWith(
    expect.objectContaining({ optionIds: ['egg'], displayPrice: 2_200 }),
  );
});

describe('pedido do garçom já montado', () => {
  async function open(menu: WaiterProduct) {
    waiter.products = [menu];
    const { device } = waiter as unknown as {
      device: { update: (change: () => unknown) => void; read: () => typeof waiter.state };
    };
    device.update(() => ({
      drafts: { s1: { lines: [line], notes: '', updatedAt: Date.now() } },
      queue: [],
    }));
    render(
      <QueryClientProvider client={new QueryClient()}>
        <AddItemsScreen sessionId="s1" tableLabel="1" onBack={vi.fn()} />
      </QueryClientProvider>,
    );
    return () =>
      (device.read().drafts as Record<string, { lines: DraftLine[] } | undefined>).s1?.lines ?? [];
  }

  it('avisa e segue sem o adicional só quando o garçom escolhe', async () => {
    const lines = await open(product());
    const button = await screen.findByRole('button', { name: 'Seguir sem Bacon' });
    expect(lines()[0]).toMatchObject({ optionIds: ['bacon', 'egg'] });
    fireEvent.click(button);
    expect(lines()[0]).toMatchObject({ optionIds: ['egg'], displayPrice: 2_200, quantity: 2 });
  });

  it('com o produto esgotado por grupo obrigatório, só dá para tirar', async () => {
    const lines = await open(product({ isSoldOut: true }));
    fireEvent.click(await screen.findByRole('button', { name: 'Tirar do pedido' }));
    expect(screen.queryByRole('button', { name: /Seguir sem/ })).toBeNull();
    expect(lines()).toHaveLength(0);
  });
});
