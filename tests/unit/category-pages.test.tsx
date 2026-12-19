import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ArchivedCatalogPanel } from '@/features/catalog/components/archived-catalog-panel';
import { CategoryEditor } from '@/features/catalog/components/category-editor';
import { CategoryForm } from '@/features/catalog/components/category-form';
import { CategoryManagerList } from '@/features/catalog/components/category-manager-list';
import { CategoryProductsPanel } from '@/features/catalog/components/category-products-panel';

const mocks = vi.hoisted(() => ({
  push: vi.fn(),
  refresh: vi.fn(),
  createCategoryAction: vi.fn(),
  updateCategoryAction: vi.fn(),
  restoreProductAction: vi.fn(),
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
  setProductAvailabilityAction: vi.fn(),
  updateProductPriceAction: vi.fn(),
  restoreCategoryAction: vi.fn(),
  restoreProductAction: mocks.restoreProductAction,
}));

vi.mock('@/features/catalog/catalog-tools-actions', () => ({
  duplicateCategoryAction: vi.fn(),
  setCategoryProductsSoldOutAction: vi.fn(),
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

  it('a página da categoria abre em Produtos e salva informações e horário juntos', async () => {
    mocks.updateCategoryAction.mockResolvedValue({ success: true });
    render(
      <CategoryEditor
        category={category}
        productCount={2}
        productsPanel={<p>painel de produtos</p>}
      />,
    );

    expect(screen.getByRole('heading', { level: 1, name: 'Lanches' })).toBeInTheDocument();
    expect(screen.getByText('Visível')).toBeInTheDocument();
    expect(screen.getByText('Sempre que a loja está aberta')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Produtos/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('link', { name: 'Adicionar produto' })).toHaveAttribute(
      'href',
      '/dashboard/catalog/products/new?categoryId=category-1',
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Horário' }));
    fireEvent.click(screen.getByRole('button', { name: 'Sáb' }));
    fireEvent.click(screen.getByRole('switch', { name: 'Visível no cardápio' }));
    expect(screen.getByText('Alterações não salvas')).toBeInTheDocument();

    const [saveButton] = screen.getAllByRole('button', { name: 'Salvar alterações' });
    await act(async () => {
      fireEvent.click(saveButton!);
    });

    const formData = mocks.updateCategoryAction.mock.calls[0][1] as FormData;
    expect(mocks.updateCategoryAction.mock.calls[0][0]).toBe('category-1');
    expect(formData.get('name')).toBe('Lanches');
    expect(formData.get('version')).toBe('3');
    expect(formData.get('availableWeekdays')).toBe('SATURDAY');
    expect(formData.get('isActive')).toBe('false');
    expect(mocks.push).not.toHaveBeenCalled();
    expect(mocks.refresh).toHaveBeenCalled();
    expect(screen.queryByText('Alterações não salvas')).not.toBeInTheDocument();
  });

  it('Descartar volta ao que está salvo', () => {
    render(<CategoryEditor category={category} productCount={0} productsPanel={null} />);

    fireEvent.click(screen.getByRole('tab', { name: 'Horário' }));
    fireEvent.click(screen.getByRole('switch', { name: 'Visível no cardápio' }));
    fireEvent.click(screen.getByRole('button', { name: 'Descartar' }));

    expect(screen.getByRole('switch', { name: 'Visível no cardápio' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(screen.queryByText('Alterações não salvas')).not.toBeInTheDocument();
  });

  it('lista as categorias com produtos e visibilidade, e Organizar mostra as setas', () => {
    const categories = [
      {
        id: 'c1',
        name: 'Lanches',
        description: null,
        isActive: true,
        imageAssetId: null,
        _count: { products: 3 },
      },
      {
        id: 'c2',
        name: 'Bebidas',
        description: null,
        isActive: false,
        imageAssetId: null,
        _count: { products: 1 },
      },
    ];
    render(<CategoryManagerList categories={categories} canManageCatalog canReorderCatalog />);

    expect(screen.getByRole('heading', { level: 1, name: 'Categorias' })).toBeInTheDocument();
    expect(screen.getByText('2 categorias · a ordem aqui é a do cardápio')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Lanches/ })).toHaveAttribute(
      'href',
      '/dashboard/catalog/categories/c1',
    );
    expect(screen.getAllByText('Oculta').length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: /Organizar/ }));
    expect(screen.getByRole('heading', { level: 1, name: 'Organizar' })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Mover categoria Lanches para cima' }),
    ).toBeDisabled();
    expect(
      screen.getByRole('button', { name: 'Mover categoria Lanches para baixo' }),
    ).toBeEnabled();

    fireEvent.click(screen.getAllByRole('button', { name: 'Concluir' })[0]!);
    expect(screen.getByRole('heading', { level: 1, name: 'Categorias' })).toBeInTheDocument();
  });

  it('os produtos da categoria mostram preço, adicionais e o interruptor de venda', () => {
    render(
      <CategoryProductsPanel
        categoryId="category-1"
        categoryName="Lanches"
        products={[
          {
            id: 'p1',
            name: 'X-Salada',
            imageUrl: null,
            imageAssetId: null,
            basePrice: 2000,
            isAvailable: true,
            isSoldOut: true,
            isFeatured: true,
            _count: { optionGroups: 1 },
          },
        ]}
        canManageCatalog
        canReorderCatalog
        canManageAvailability
      />,
    );

    expect(screen.getByText(/1 grupo de adicionais/)).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Destaque' })).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'À venda: X-Salada' })).toHaveAttribute(
      'aria-checked',
      'false',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Organizar' }));
    expect(screen.getByRole('button', { name: 'Mover produto X-Salada para cima' })).toBeDisabled();
  });

  it('arquivados: categorias e produtos separados, com Restaurar compacto em cada linha', async () => {
    mocks.restoreProductAction.mockResolvedValue({ success: true });
    render(
      <ArchivedCatalogPanel
        categories={[
          {
            id: 'cat-1',
            name: 'Sobremesas',
            description: null,
            archivedAt: new Date(Date.now() - 3 * 86_400_000),
            archiveReason: null,
            _count: { products: 3 },
          },
        ]}
        products={[
          {
            id: 'prod-1',
            name: 'Pudim',
            basePrice: 1290,
            archivedAt: null,
            archiveReason: 'Saiu do cardápio',
            category: { id: 'cat-1', name: 'Sobremesas' },
          },
        ]}
      />,
    );

    expect(screen.getByRole('heading', { level: 2, name: 'Categorias · 1' })).toBeInTheDocument();
    expect(screen.getByText(/3 produtos · arquivada há 3 dias/)).toBeInTheDocument();
    expect(screen.getByText(/em Sobremesas/)).toBeInTheDocument();
    expect(screen.getByText('“Saiu do cardápio”')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Restaurar produto Pudim' }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Restaurar produto' }));
    });
    expect(mocks.restoreProductAction).toHaveBeenCalledWith('prod-1');
    expect(mocks.refresh).toHaveBeenCalled();
  });
});
