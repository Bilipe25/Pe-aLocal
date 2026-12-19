import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  CATEGORY_PRESETS,
  findCategoryPreset,
  findExistingCategoryForPreset,
} from '@/domain/catalog/category-presets';
import { CategoryMenu } from '@/features/catalog/components/category-actions';
import { CategoryForm } from '@/features/catalog/components/category-form';
import { CategoryPresetPicker } from '@/features/catalog/components/category-preset-picker';

const mocks = vi.hoisted(() => ({
  push: vi.fn(),
  refresh: vi.fn(),
  createCategoryAction: vi.fn(),
  createCategoryFromPresetAction: vi.fn(),
  setCategoryProductsSoldOutAction: vi.fn(),
  bulkAdjustPricesAction: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mocks.push, refresh: mocks.refresh }),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/features/ai/components/ai-writing-assist', () => ({ AiWritingAssist: () => null }));
vi.mock('@/features/ai/components/ai-menu-import', () => ({ AiMenuImportTool: () => null }));
vi.mock('@/features/catalog/actions', () => ({
  createCategoryAction: mocks.createCategoryAction,
  updateCategoryAction: vi.fn(),
  archiveCategoryAction: vi.fn(),
  setCategoryActiveAction: vi.fn(),
}));
vi.mock('@/features/catalog/catalog-tools-actions', () => ({
  createCategoryFromPresetAction: mocks.createCategoryFromPresetAction,
  setCategoryProductsSoldOutAction: mocks.setCategoryProductsSoldOutAction,
  bulkAdjustPricesAction: mocks.bulkAdjustPricesAction,
  duplicateCategoryAction: vi.fn(),
  applyCatalogTemplateAction: vi.fn(),
  importCatalogAction: vi.fn(),
  listStoreOptionsByNameAction: vi.fn(async () => ({ success: true, data: [] })),
  setOptionAvailabilityByNameAction: vi.fn(),
}));

const products = [
  { name: 'Pizza Calabresa', basePrice: 4990, isSoldOut: false },
  { name: 'Pizza Mussarela', basePrice: 4590, isSoldOut: true },
];

function openMenu() {
  fireEvent.pointerDown(screen.getByRole('button', { name: 'Ações da categoria Pizzas' }), {
    button: 0,
    ctrlKey: false,
  });
  return screen.getByRole('menu');
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
      unobserve() {}
    },
  );
});

describe('modelos de categoria', () => {
  it('os modelos que reaproveitam o cardápio pronto continuam com produtos', () => {
    for (const key of ['lanches', 'pizzas', 'porcoes', 'pratos', 'acai', 'bebidas']) {
      expect(findCategoryPreset(key)?.products.length, key).toBeGreaterThan(0);
    }
    expect(new Set(CATEGORY_PRESETS.map((preset) => preset.key)).size).toBe(
      CATEGORY_PRESETS.length,
    );
  });

  it('reconhece a categoria que a loja já tem, sem acento e por outro nome', () => {
    const bebidas = findCategoryPreset('bebidas')!;
    expect(findExistingCategoryForPreset(bebidas, [{ name: '  REFRIGERANTES ' }])).toEqual({
      name: '  REFRIGERANTES ',
    });
    const acai = findCategoryPreset('acai')!;
    expect(findExistingCategoryForPreset(acai, [{ name: 'Acai' }])).toBeTruthy();
    expect(findExistingCategoryForPreset(acai, [{ name: 'Pizzas' }])).toBeUndefined();
  });

  it('na grade, o modelo que já existe leva para a categoria existente', () => {
    const bebidas = findCategoryPreset('bebidas')!;
    const cafe = findCategoryPreset('cafe-da-manha')!;
    render(
      <CategoryPresetPicker
        choices={[
          { preset: bebidas, existing: { id: 'cat-9', name: 'Refrigerantes' } },
          { preset: cafe },
        ]}
      />,
    );

    expect(screen.getByRole('link', { name: /Em branco/ })).toHaveAttribute(
      'href',
      '/dashboard/catalog/categories/new?modelo=em-branco',
    );
    // O modelo que já existe vai para "Você já tem estas": abre a categoria ou cria assim mesmo.
    const taken = screen.getByRole('list', { name: 'Modelos que você já tem' });
    expect(
      within(taken).getByRole('link', { name: 'Você já tem “Refrigerantes”' }),
    ).toHaveAttribute('href', '/dashboard/catalog/categories/cat-9');
    expect(within(taken).getByRole('link', { name: 'Usar mesmo assim' })).toHaveAttribute(
      'href',
      '/dashboard/catalog/categories/new?modelo=bebidas',
    );
    const cafeLink = screen.getByRole('link', { name: /Café da manhã/ });
    expect(cafeLink).toHaveAttribute(
      'href',
      '/dashboard/catalog/categories/new?modelo=cafe-da-manha',
    );
    expect(cafeLink).toHaveTextContent('Das 6h às 11h');
  });

  it('o formulário vem preenchido e cria com os produtos de exemplo', async () => {
    mocks.createCategoryFromPresetAction.mockResolvedValue({
      success: true,
      data: { id: 'new-cat', products: 3 },
    });
    render(
      <CategoryForm
        preset={{
          key: 'cafe-da-manha',
          name: 'Café da manhã',
          description: 'Servido só pela manhã.',
          weekdays: [],
          startMinute: 360,
          endMinuteExclusive: 660,
          sampleProducts: [
            { name: 'Pão na chapa', price: 690 },
            { name: 'Café com leite', price: 590 },
            { name: 'Misto quente', price: 1190 },
          ],
        }}
      />,
    );

    expect(screen.getByLabelText('Nome')).toHaveValue('Café da manhã');
    expect(screen.getByLabelText('Das')).toHaveValue('06:00');
    expect(screen.getByLabelText('Até')).toHaveValue('11:00');
    expect(screen.getByRole('checkbox', { name: /Já criar estes 3 produtos/ })).toBeChecked();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Criar categoria' }));
    });

    const formData = mocks.createCategoryFromPresetAction.mock.calls[0][0] as FormData;
    expect(formData.get('presetKey')).toBe('cafe-da-manha');
    expect(formData.get('includeSamples')).toBe('true');
    expect(mocks.createCategoryAction).not.toHaveBeenCalled();
    expect(mocks.push).toHaveBeenCalledWith('/dashboard/catalog/categories/new-cat?aba=produtos');
  });

  it('sem os exemplos marcados, avisa o servidor para não criar produtos', async () => {
    mocks.createCategoryFromPresetAction.mockResolvedValue({
      success: true,
      data: { id: 'new-cat', products: 0 },
    });
    render(
      <CategoryForm
        preset={{
          key: 'bebidas',
          name: 'Bebidas',
          description: '',
          weekdays: [],
          startMinute: null,
          endMinuteExclusive: null,
          sampleProducts: [{ name: 'Água', price: 400 }],
        }}
      />,
    );
    fireEvent.click(screen.getByRole('checkbox', { name: /Já criar este produto/ }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Criar categoria' }));
    });
    const formData = mocks.createCategoryFromPresetAction.mock.calls[0][0] as FormData;
    expect(formData.get('includeSamples')).toBe('false');
  });
});

describe('menu ⋯ da categoria', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('mostra as ações para todos os produtos, com a contagem dos esgotados', () => {
    render(
      <CategoryMenu
        categoryId="cat-1"
        categoryName="Pizzas"
        products={products}
        canManageCatalog
        canManageAvailability
        canArchiveCatalog
      />,
    );

    const menu = openMenu();
    expect(within(menu).getByText('Todos os produtos da categoria')).toBeInTheDocument();
    expect(within(menu).getByRole('menuitem', { name: /Reajustar preços/ })).toBeInTheDocument();
    expect(
      within(menu).getByRole('menuitem', { name: /Marcar todos como esgotados/ }),
    ).toBeInTheDocument();
    expect(
      within(menu).getByRole('menuitem', { name: /Voltar a vender\s*1 esgotado/ }),
    ).toBeInTheDocument();
  });

  it('esgotar pede confirmação antes de mexer no cardápio', async () => {
    mocks.setCategoryProductsSoldOutAction.mockResolvedValue({
      success: true,
      data: { updated: 1 },
    });
    vi.useFakeTimers();
    render(
      <CategoryMenu
        categoryId="cat-1"
        categoryName="Pizzas"
        products={products}
        canManageCatalog
        canManageAvailability
        canArchiveCatalog={false}
      />,
    );

    fireEvent.click(
      within(openMenu()).getByRole('menuitem', { name: /Marcar todos como esgotados/ }),
    );
    await act(async () => {
      vi.runAllTimers();
    });
    vi.useRealTimers();
    expect(mocks.setCategoryProductsSoldOutAction).not.toHaveBeenCalled();

    const dialog = screen.getByRole('dialog', { name: 'Esgotar tudo em "Pizzas"?' });
    expect(dialog).toHaveTextContent('O produto continua no cardápio com o aviso "Esgotado"');
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Marcar como esgotados' }));
    });
    expect(mocks.setCategoryProductsSoldOutAction).toHaveBeenCalledWith('cat-1', true);
  });

  it('sem permissão de catálogo, não oferece editar nem reajustar', () => {
    render(
      <CategoryMenu
        categoryId="cat-1"
        categoryName="Pizzas"
        products={products}
        canManageCatalog={false}
        canManageAvailability
        canArchiveCatalog={false}
      />,
    );

    const menu = openMenu();
    expect(within(menu).queryByRole('menuitem', { name: /Editar categoria/ })).toBeNull();
    expect(within(menu).queryByRole('menuitem', { name: /Reajustar preços/ })).toBeNull();
    expect(
      within(menu).getByRole('menuitem', { name: /Marcar todos como esgotados/ }),
    ).toBeInTheDocument();
  });
});
