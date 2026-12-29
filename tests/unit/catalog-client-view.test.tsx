import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { CatalogClientView } from '@/features/catalog/components/catalog-client-view';

const mocks = vi.hoisted(() => ({
  refresh: vi.fn(),
  desktop: false,
  moveCategoryAction: vi.fn(),
  moveProductAction: vi.fn(),
  setProductAvailabilityAction: vi.fn(),
  setCategoryActiveAction: vi.fn(),
  updateProductPriceAction: vi.fn(),
  setCategoryProductsSoldOutAction: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: mocks.refresh, push: vi.fn() }),
}));

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock('@/features/catalog/actions', () => ({
  moveCategoryAction: mocks.moveCategoryAction,
  moveProductAction: mocks.moveProductAction,
  moveOptionAction: vi.fn(),
  moveOptionGroupAction: vi.fn(),
  setProductAvailabilityAction: mocks.setProductAvailabilityAction,
  setCategoryActiveAction: mocks.setCategoryActiveAction,
  archiveCategoryAction: vi.fn(),
}));

vi.mock('@/features/catalog/catalog-tools-actions', () => ({
  applyCatalogTemplateAction: vi.fn(),
  bulkAdjustPricesAction: vi.fn(),
  importCatalogAction: vi.fn(),
  listStoreOptionsByNameAction: vi.fn(async () => ({ success: true, data: [] })),
  setOptionAvailabilityByNameAction: vi.fn(),
  updateProductPriceAction: mocks.updateProductPriceAction,
  setCategoryProductsSoldOutAction: mocks.setCategoryProductsSoldOutAction,
}));

vi.mock('@/features/ai/components/ai-menu-import', () => ({
  AiMenuImportTool: () => null,
}));

const categories = [
  { id: 'category-1', name: 'Hambúrgueres', isActive: true, _count: { products: 3 } },
  { id: 'category-2', name: 'Bebidas', isActive: true, _count: { products: 1 } },
];

function product(overrides: Record<string, unknown>) {
  return {
    imageUrl: null,
    imageAssetId: null,
    isAvailable: true,
    isFeatured: false,
    isSoldOut: false,
    allowNotes: true,
    sortOrder: 1_000,
    _count: { optionGroups: 0 },
    category: { id: 'category-1', name: 'Hambúrgueres' },
    ...overrides,
  } as {
    id: string;
    name: string;
    basePrice: number;
    imageUrl: string | null;
    imageAssetId: string | null;
    isAvailable: boolean;
    isFeatured: boolean;
    isSoldOut: boolean;
    allowNotes: boolean;
    sortOrder: number;
    _count: { optionGroups: number };
    category: { id: string; name: string };
  };
}

const products = [
  product({
    id: 'product-1',
    name: 'X-Burguer Clássico',
    imageAssetId: 'asset-product-1',
    basePrice: 2_490,
    isFeatured: true,
    _count: { optionGroups: 2 },
  }),
  product({ id: 'product-2', name: 'X-Salada', basePrice: 2_690, sortOrder: 2_000 }),
  product({
    id: 'product-4',
    name: 'X-Bacon',
    basePrice: 2_990,
    isAvailable: false,
    sortOrder: 3_000,
  }),
  product({
    id: 'product-3',
    name: 'Suco Natural',
    basePrice: 900,
    isSoldOut: true,
    category: { id: 'category-2', name: 'Bebidas' },
  }),
];

type Props = Partial<React.ComponentProps<typeof CatalogClientView>>;

function renderCatalog(props: Props = {}) {
  return render(
    <CatalogClientView
      storeId="store-1"
      categories={categories}
      products={products}
      readinessIssues={[]}
      canManageCatalog
      canReorderCatalog
      canManageAvailability
      canArchiveCatalog
      {...props}
    />,
  );
}

describe('CatalogClientView', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.desktop = false;
    mocks.setProductAvailabilityAction.mockResolvedValue({ success: true, data: {} });
    mocks.updateProductPriceAction.mockResolvedValue({ success: true, data: {} });
    mocks.setCategoryProductsSoldOutAction.mockResolvedValue({
      success: true,
      data: { updated: 1 },
    });
    mocks.setCategoryActiveAction.mockResolvedValue({ success: true, data: {} });
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
        unobserve() {}
      },
    );
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: mocks.desktop,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    vi.stubGlobal('scrollTo', () => {});
    const stored = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => void stored.set(key, value),
      removeItem: (key: string) => void stored.delete(key),
      clear: () => stored.clear(),
    });
  });

  it('mostra o resumo, o atalho de categorias e um interruptor por produto', () => {
    renderCatalog();

    expect(screen.getByRole('heading', { level: 1, name: 'Produtos' })).toBeInTheDocument();
    expect(screen.getByText('1 esgotado')).toBeInTheDocument();
    expect(screen.getByText('Pronto para vender')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Categorias' })).toHaveAttribute(
      'href',
      '/dashboard/catalog/categories',
    );
    expect(screen.getByRole('switch', { name: 'À venda: X-Burguer Clássico' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(screen.getByRole('switch', { name: 'À venda: Suco Natural' })).toHaveAttribute(
      'aria-checked',
      'false',
    );
    expect(screen.getByText('2 grupos de adicionais')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Adicionar em Hambúrgueres' })).toHaveAttribute(
      'href',
      '/dashboard/catalog/products/new?categoryId=category-1',
    );
  });

  it('recolhe e abre categorias, uma a uma ou todas, e lembra a escolha', () => {
    const { unmount } = renderCatalog();

    const toggle = screen.getByRole('button', { name: 'Recolher Hambúrgueres' });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(toggle);
    expect(screen.getByRole('button', { name: 'Abrir Hambúrgueres' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    expect(screen.queryByText('X-Salada')).not.toBeVisible();
    expect(screen.getByText('Suco Natural')).toBeVisible();

    // Volta recolhida em outra visita.
    unmount();
    renderCatalog();
    expect(screen.queryByText('X-Salada')).not.toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: 'Recolher todas' }));
    expect(screen.queryByText('Suco Natural')).not.toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Abrir todas' }));
    expect(screen.getByText('X-Salada')).toBeVisible();
    expect(screen.getByText('Suco Natural')).toBeVisible();
  });

  it('marca como esgotado pelo interruptor', async () => {
    renderCatalog();

    await act(async () => {
      fireEvent.click(screen.getByRole('switch', { name: 'À venda: X-Burguer Clássico' }));
    });

    expect(mocks.setProductAvailabilityAction).toHaveBeenCalledWith('product-1', {
      isSoldOut: true,
    });
    expect(mocks.refresh).toHaveBeenCalled();
  });

  it('pausado não é interruptor: abre a edição rápida', () => {
    renderCatalog();

    expect(screen.queryByRole('switch', { name: 'À venda: X-Bacon' })).not.toBeInTheDocument();
    expect(screen.getByText('fora do cardápio', { exact: false })).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: 'Pausado: X-Bacon. Abrir disponibilidade' }),
    );

    const dialog = screen.getByRole('dialog', { name: 'X-Bacon' });
    expect(within(dialog).getByRole('radio', { name: /Pausado/ })).toHaveAttribute(
      'aria-checked',
      'true',
    );
  });

  it('edita preço e disponibilidade na folha de baixo', async () => {
    renderCatalog();

    fireEvent.click(
      screen.getByRole('button', { name: 'Editar X-Burguer Clássico: preço e disponibilidade' }),
    );
    const dialog = screen.getByRole('dialog', { name: 'X-Burguer Clássico' });
    expect(within(dialog).getByText('Hambúrgueres · 2 grupos de adicionais')).toBeInTheDocument();
    expect(within(dialog).getByRole('link', { name: 'Página do produto' })).toHaveAttribute(
      'href',
      '/dashboard/catalog/products/product-1/edit',
    );

    fireEvent.change(within(dialog).getByLabelText('Preço'), { target: { value: '27,50' } });
    fireEvent.click(within(dialog).getByRole('radio', { name: /Esgotado/ }));
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    });

    expect(mocks.updateProductPriceAction).toHaveBeenCalledWith('product-1', 27.5);
    expect(mocks.setProductAvailabilityAction).toHaveBeenCalledWith('product-1', {
      isAvailable: true,
      isSoldOut: true,
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('não salva preço inválido', async () => {
    renderCatalog();

    fireEvent.click(
      screen.getByRole('button', { name: 'Editar X-Salada: preço e disponibilidade' }),
    );
    const dialog = screen.getByRole('dialog', { name: 'X-Salada' });
    fireEvent.change(within(dialog).getByLabelText('Preço'), { target: { value: 'abc' } });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    });

    expect(within(dialog).getByText('Preço inválido. Use o formato 29,90.')).toBeInTheDocument();
    expect(mocks.updateProductPriceAction).not.toHaveBeenCalled();
  });

  it('filtro Esgotados explica o estado e volta a vender a categoria', async () => {
    renderCatalog();

    const chips = screen.getByRole('group', { name: 'Filtrar produtos' });
    fireEvent.click(within(chips).getByRole('button', { name: /Esgotados/ }));

    expect(
      screen.getByText(
        'Esgotado continua no cardápio com o aviso, mas o cliente não consegue pedir.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('· 1 de 1 esgotado')).toBeInTheDocument();
    expect(screen.queryByText('X-Salada')).not.toBeInTheDocument();
    expect(screen.getByText(/Os outros 3 produtos estão à venda/)).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Voltar a vender' }));
    });
    expect(mocks.setCategoryProductsSoldOutAction).toHaveBeenCalledWith('category-2', false);
  });

  it('busca em todas as categorias, destaca o trecho e mostra a categoria', () => {
    renderCatalog();

    fireEvent.change(screen.getByRole('searchbox', { name: 'Buscar produto' }), {
      target: { value: 'x-b' },
    });

    expect(screen.getByText('Buscando em todas as categorias')).toBeInTheDocument();
    expect(screen.getByText('2 resultados para “x-b”')).toBeInTheDocument();
    expect(document.querySelectorAll('mark')).toHaveLength(2);
    expect(screen.queryByRole('group', { name: 'Filtrar produtos' })).not.toBeInTheDocument();
  });

  it('busca vazia oferece criar o produto e ver arquivados', () => {
    renderCatalog();

    fireEvent.change(screen.getByRole('searchbox', { name: 'Buscar produto' }), {
      target: { value: 'pizza' },
    });

    expect(screen.getByRole('heading', { name: 'Nenhum produto com “pizza”' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Criar produto “pizza”/ })).toHaveAttribute(
      'href',
      '/dashboard/catalog/products/new?nome=pizza',
    );
    expect(screen.getByRole('link', { name: /Ver arquivados/ })).toHaveAttribute(
      'href',
      '/dashboard/catalog/archived',
    );
  });

  it('menu ⋯ reúne ações raras e liga o modo de organizar', () => {
    vi.useFakeTimers();
    renderCatalog();

    fireEvent.click(screen.getByRole('button', { name: 'Mais ações do catálogo' }));
    const sheet = screen.getByRole('dialog', { name: 'Catálogo' });
    expect(within(sheet).getByRole('link', { name: 'Nova categoria' })).toHaveAttribute(
      'href',
      '/dashboard/catalog/categories/new',
    );
    expect(within(sheet).getByRole('heading', { name: 'Ferramentas' })).toBeInTheDocument();
    expect(within(sheet).getByRole('button', { name: /Reajustar preços/ })).toBeInTheDocument();

    fireEvent.click(within(sheet).getByRole('button', { name: 'Organizar ordem' }));
    act(() => {
      vi.runAllTimers();
    });
    vi.useRealTimers();

    expect(
      screen.getByRole('button', { name: 'Mover categoria Hambúrgueres para baixo' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
  });

  it('categoria oculta avisa e volta ao cardápio com Mostrar', async () => {
    renderCatalog({
      categories: [categories[0]!, { ...categories[1]!, isActive: false }],
    });

    expect(screen.getByText('Oculta')).toBeInTheDocument();
    expect(screen.getByText('Os clientes não veem esta categoria.')).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Mostrar' }));
    });
    expect(mocks.setCategoryActiveAction).toHaveBeenCalledWith('category-2', true);
  });

  it('ajustes pendentes aparecem numa faixa com Ver', () => {
    renderCatalog({
      readinessIssues: [
        {
          type: 'product_missing_image',
          entityId: 'product-3',
          entityName: 'Suco Natural',
          message: 'Suco Natural está sem foto.',
        },
      ],
    });

    expect(screen.getByText('1 ajuste necessário:')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ver' }));
    expect(screen.getByRole('link', { name: 'Suco Natural está sem foto.' })).toHaveAttribute(
      'href',
      '/dashboard/catalog/products/product-3/edit',
    );
  });

  it('equipe que só cuida da disponibilidade não vê cadastro nem preço', () => {
    renderCatalog({ canManageCatalog: false, canReorderCatalog: false, canArchiveCatalog: false });

    expect(
      screen.getByText('Seu acesso: mudar a disponibilidade. Preço e cadastro ficam com o dono.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Categorias' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Produto/ })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Editar X-Salada: preço e disponibilidade' }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'À venda: X-Salada' })).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: 'Pausado: X-Bacon. Abrir disponibilidade' }),
    );
    const dialog = screen.getByRole('dialog', { name: 'X-Bacon' });
    expect(within(dialog).queryByLabelText('Preço')).not.toBeInTheDocument();
    expect(
      within(dialog).queryByRole('link', { name: 'Página do produto' }),
    ).not.toBeInTheDocument();
  });

  it('no computador o preço abre o painel ao lado e a coluna de filtros sai', () => {
    mocks.desktop = true;
    renderCatalog();

    expect(screen.getByRole('navigation', { name: 'Filtrar produtos' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Mudar preço de X-Salada' }));

    const panel = screen.getByRole('region', { name: 'X-Salada' });
    expect(within(panel).getByText('Edição rápida')).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Filtrar produtos' })).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.click(within(panel).getByRole('button', { name: 'Fechar edição rápida' }));
    expect(screen.getByRole('navigation', { name: 'Filtrar produtos' })).toBeInTheDocument();
  });
});
