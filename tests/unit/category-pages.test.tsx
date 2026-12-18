import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { CategoryForm } from '@/features/catalog/components/category-form';
import { CategoryProductsPanel } from '@/features/catalog/components/category-products-panel';

const mocks = vi.hoisted(() => ({
  push: vi.fn(),
  refresh: vi.fn(),
  createCategoryAction: vi.fn(),
  updateCategoryAction: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mocks.push, refresh: mocks.refresh }),
}));

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

vi.mock('@/features/ai/components/ai-writing-assist', () => ({ AiWritingAssist: () => null }));

vi.mock('@/features/catalog/actions', () => ({
  createCategoryAction: mocks.createCategoryAction,
  updateCategoryAction: mocks.updateCategoryAction,
  archiveCategoryAction: vi.fn(),
  setCategoryActiveAction: vi.fn(),
  moveProductAction: vi.fn(),
  moveCategoryAction: vi.fn(),
  moveOptionAction: vi.fn(),
  moveOptionGroupAction: vi.fn(),
  reorderCategoriesAction: vi.fn(),
  reorderProductsAction: vi.fn(),
}));

vi.mock('@/features/catalog/catalog-tools-actions', () => ({
  duplicateCategoryAction: vi.fn(),
}));

const category = {
  id: 'category-1',
  name: 'Lanches',
  description: null,
  sortOrder: 1000,
  isActive: true,
  availableWeekdays: [],
  availableStartMinute: null,
  availableEndMinuteExclusive: null,
  version: 3,
  archivedAt: null,
};

describe('páginas de categoria', () => {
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

  it('categoria vazia oferece "Cadastrar o primeiro produto" já nela', () => {
    render(
      <CategoryProductsPanel
        categoryId="category-1"
        categoryName="Lanches"
        products={[]}
        canManageCatalog
        canReorderCatalog
      />,
    );

    expect(screen.getByRole('link', { name: 'Cadastrar o primeiro produto' })).toHaveAttribute(
      'href',
      '/dashboard/catalog/products/new?categoryId=category-1',
    );
  });

  it('ao criar, abre a categoria na aba Produtos', async () => {
    mocks.createCategoryAction.mockResolvedValue({ success: true, data: { id: 'new-id' } });
    render(<CategoryForm />);

    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Porções' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Criar categoria' }));
    });

    expect(mocks.createCategoryAction).toHaveBeenCalledTimes(1);
    expect(mocks.push).toHaveBeenCalledWith('/dashboard/catalog/categories/new-id?aba=produtos');
  });

  it('separa a edição em abas e salva os dados das duas primeiras juntos', async () => {
    mocks.updateCategoryAction.mockResolvedValue({ success: true });
    render(
      <CategoryForm
        category={category}
        productCount={0}
        productsPanel={<p>painel de produtos</p>}
      />,
    );

    expect(screen.getByRole('tab', { name: 'Informações' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByRole('tab', { name: /Disponibilidade/ })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Produtos/ })).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Salvar categoria' }));
    });

    const formData = mocks.updateCategoryAction.mock.calls[0][1] as FormData;
    expect(mocks.updateCategoryAction.mock.calls[0][0]).toBe('category-1');
    expect(formData.get('name')).toBe('Lanches');
    expect(formData.get('version')).toBe('3');
    expect(formData.has('availableWeekdays')).toBe(true);
    expect(mocks.push).not.toHaveBeenCalled();
    expect(mocks.refresh).toHaveBeenCalled();
  });
});
