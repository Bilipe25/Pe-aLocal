import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { normalizePrice, ProductForm } from '@/features/catalog/components/product-form';
import { ProductOptionGroupsEditor } from '@/features/catalog/components/product-option-groups-editor';

const mocks = vi.hoisted(() => ({
  refresh: vi.fn(),
  push: vi.fn(),
  updateProductAction: vi.fn(),
  createProductAction: vi.fn(),
  setProductAvailabilityAction: vi.fn(),
  archiveProductAction: vi.fn(),
  setOptionAvailabilityAction: vi.fn(),
  moveOptionGroupAction: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: mocks.refresh, push: mocks.push }),
}));

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock('@/features/ai/components/ai-writing-assist', () => ({
  AiWritingAssist: () => null,
}));

vi.mock('@/features/catalog/actions', () => ({
  updateProductAction: mocks.updateProductAction,
  createProductAction: mocks.createProductAction,
  setProductAvailabilityAction: mocks.setProductAvailabilityAction,
  archiveProductAction: mocks.archiveProductAction,
  createOptionAction: vi.fn(),
  createOptionGroupAction: vi.fn(),
  deleteOptionAction: vi.fn(),
  deleteOptionGroupAction: vi.fn(),
  moveOptionGroupAction: mocks.moveOptionGroupAction,
  moveOptionAction: vi.fn(),
  moveCategoryAction: vi.fn(),
  moveProductAction: vi.fn(),
  updateOptionAction: vi.fn(),
  updateOptionGroupAction: vi.fn(),
}));

vi.mock('@/features/catalog/catalog-tools-actions', () => ({
  duplicateProductAction: vi.fn(),
  setOptionAvailabilityAction: mocks.setOptionAvailabilityAction,
  copyOptionGroupsAction: vi.fn(),
}));

const categories = [
  { id: 'category-1', name: 'Hambúrgueres' },
  { id: 'category-2', name: 'Bebidas' },
];

const product = {
  id: 'product-1',
  categoryId: 'category-1',
  name: 'X-Salada',
  description: 'Hambúrguer 180g.',
  basePrice: 2_000,
  isAvailable: true,
  isFeatured: false,
  isSoldOut: false,
  allowNotes: true,
  tags: [],
  servesPeople: null,
  sortOrder: 1_000,
  version: 3,
  archivedAt: null,
};

function renderProduct(overrides: Partial<typeof product> = {}) {
  return render(
    <ProductForm
      categories={categories}
      product={{ ...product, ...overrides }}
      addonsCount={1}
      imageSlot={<div>foto</div>}
      addons={<div>lista de adicionais</div>}
    />,
  );
}

describe('página do produto', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.updateProductAction.mockResolvedValue({ success: true, data: undefined });
    mocks.setProductAvailabilityAction.mockResolvedValue({ success: true, data: {} });
    mocks.setOptionAvailabilityAction.mockResolvedValue({ success: true, data: {} });
    mocks.moveOptionGroupAction.mockResolvedValue({ success: true, data: undefined });
  });

  it('mostra categoria, nome, abas e a disponibilidade em três estados', () => {
    renderProduct();

    expect(screen.getByRole('heading', { level: 1, name: 'X-Salada' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Voltar' })).toHaveAttribute(
      'href',
      '/dashboard/catalog',
    );
    expect(screen.getByRole('tab', { name: 'Dados' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: /Adicionais/ })).toHaveTextContent('1');
    const [mobileGroup] = screen.getAllByRole('radiogroup', { name: 'Disponibilidade' });
    expect(within(mobileGroup!).getByRole('radio', { name: 'À venda' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(screen.getAllByText('Aparece no cardápio e pode ser pedido.').length).toBeGreaterThan(0);
  });

  it('a barra de alterações aparece ao mudar algo e Descartar volta ao salvo', () => {
    renderProduct();

    expect(screen.queryByText('Alterações não salvas')).not.toBeInTheDocument();
    const [mobileGroup] = screen.getAllByRole('radiogroup', { name: 'Disponibilidade' });
    fireEvent.click(within(mobileGroup!).getByRole('radio', { name: 'Pausado' }));

    expect(screen.getByText('Alterações não salvas')).toBeInTheDocument();
    expect(
      screen.getAllByText('Some do cardápio até você voltar a mostrar.').length,
    ).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: 'Descartar' }));
    expect(screen.queryByText('Alterações não salvas')).not.toBeInTheDocument();
    // Descartar remonta o formulário: busca o grupo de novo.
    const [restored] = screen.getAllByRole('radiogroup', { name: 'Disponibilidade' });
    expect(within(restored!).getByRole('radio', { name: 'À venda' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
  });

  it('salvar grava os dados e marca esgotado com a ação própria', async () => {
    renderProduct();

    const [mobileGroup] = screen.getAllByRole('radiogroup', { name: 'Disponibilidade' });
    fireEvent.click(within(mobileGroup!).getByRole('radio', { name: 'Esgotado' }));
    fireEvent.click(screen.getByRole('switch', { name: 'Destaque' }));
    fireEvent.click(screen.getByRole('button', { name: 'Sem glúten' }));

    const form = screen.getByLabelText('Nome').closest('form')!;
    await act(async () => {
      fireEvent.submit(form);
    });

    expect(mocks.updateProductAction).toHaveBeenCalledTimes(1);
    const [id, formData] = mocks.updateProductAction.mock.calls[0] as [string, FormData];
    expect(id).toBe('product-1');
    expect(formData.get('isAvailable')).toBe('true');
    expect(formData.get('isFeatured')).toBe('true');
    expect(formData.get('allowNotes')).toBe('true');
    expect(formData.get('tags')).toBe('GLUTEN_FREE');
    expect(formData.get('version')).toBe('3');
    expect(formData.get('basePrice')).toBe('20.00');
    expect(mocks.setProductAvailabilityAction).toHaveBeenCalledWith('product-1', {
      isSoldOut: true,
    });
    expect(mocks.refresh).toHaveBeenCalled();
  });

  it('pausar vai no formulário, sem mexer no esgotado', async () => {
    renderProduct();

    const [mobileGroup] = screen.getAllByRole('radiogroup', { name: 'Disponibilidade' });
    fireEvent.click(within(mobileGroup!).getByRole('radio', { name: 'Pausado' }));
    await act(async () => {
      fireEvent.submit(screen.getByLabelText('Nome').closest('form')!);
    });

    const [, formData] = mocks.updateProductAction.mock.calls[0] as [string, FormData];
    expect(formData.get('isAvailable')).toBe('false');
    expect(mocks.setProductAvailabilityAction).not.toHaveBeenCalled();
  });

  it('a aba Adicionais mostra os grupos', () => {
    renderProduct();

    fireEvent.click(screen.getByRole('tab', { name: /Adicionais/ }));
    expect(screen.getByRole('tab', { name: /Adicionais/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByText('lista de adicionais')).toBeInTheDocument();
  });

  it('produto novo: Adicionais travada até criar e a categoria de origem já escolhida', () => {
    render(
      <ProductForm
        categories={categories}
        defaultName="Pizza"
        defaultCategoryId={categories[1]!.id}
      />,
    );

    expect(screen.getByRole('heading', { level: 1, name: 'Novo produto' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Dados' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Adicionais' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(screen.getByLabelText('Nome')).toHaveValue('Pizza');
    expect(screen.getByLabelText('Categoria')).toHaveValue(categories[1]!.id);
    expect(screen.getAllByRole('radio', { name: 'À venda' })[0]).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(screen.getByText(/são obrigatórios/)).toBeInTheDocument();
  });

  it('produto novo vazio: mostra os dois erros e não envia', async () => {
    render(<ProductForm categories={categories} />);

    await act(async () => {
      fireEvent.click(screen.getAllByRole('button', { name: 'Criar produto' })[0]!);
    });

    expect(screen.getByText('Dê um nome ao produto.')).toBeInTheDocument();
    expect(screen.getByText('Informe o preço.')).toBeInTheDocument();
    expect(screen.getByLabelText('Nome')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText('2 campos para corrigir')).toBeInTheDocument();
    expect(mocks.createProductAction).not.toHaveBeenCalled();
  });

  it('produto novo: aceita preço com vírgula e segue para os adicionais', async () => {
    mocks.createProductAction.mockResolvedValue({ success: true, data: { id: 'new-product' } });
    render(<ProductForm categories={categories} />);

    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'X-Salada' } });
    fireEvent.change(screen.getByLabelText('Preço'), { target: { value: '24,90' } });
    await act(async () => {
      fireEvent.click(screen.getAllByRole('button', { name: 'Criar produto' })[0]!);
    });

    const formData = mocks.createProductAction.mock.calls[0]![0] as FormData;
    expect(formData.get('basePrice')).toBe('24.90');
    expect(formData.get('categoryId')).toBe(categories[0]!.id);
    expect(mocks.push).toHaveBeenCalledWith(
      '/dashboard/catalog/products/new-product/edit?aba=adicionais',
    );
  });
});

describe('adicionais do produto', () => {
  const groups = [
    {
      id: 'group-1',
      title: 'Turbine seu lanche',
      description: null,
      isRequired: false,
      isMultiple: true,
      minSelections: 0,
      maxSelections: 4,
      pricingMode: 'SUM' as never,
      kind: 'ADDON' as never,
      sortOrder: 1,
      isActive: true,
      options: [
        {
          id: 'option-1',
          name: 'Bacon extra',
          price: 400,
          description: null,
          imageAssetId: null,
          maxFlavors: null,
          sizePrices: [],
          isAvailable: true,
          sortOrder: 1,
        },
      ],
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.setOptionAvailabilityAction.mockResolvedValue({ success: true, data: {} });
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
        unobserve() {}
      },
    );
  });

  it('resume o grupo e pausa a opção pelo interruptor', async () => {
    render(<ProductOptionGroupsEditor productId="product-1" groups={groups} />);

    expect(screen.getByText('Opcional · até 4 escolhas · 1 opção')).toBeInTheDocument();
    expect(screen.getByText('+ R$ 4,00')).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByRole('switch', { name: 'Disponível: Bacon extra' }));
    });
    expect(mocks.setOptionAvailabilityAction).toHaveBeenCalledWith('option-1', false);
  });

  it('tocar na opção abre a edição com mover e excluir', () => {
    render(<ProductOptionGroupsEditor productId="product-1" groups={groups} />);

    fireEvent.click(screen.getByRole('button', { name: /^Bacon extra/ }));
    expect(screen.getByRole('button', { name: /^Bacon extra/ })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    expect(screen.getByRole('button', { name: 'Excluir opção' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Ordenar opção Bacon extra' })).toBeInTheDocument();
  });
});

describe('preço digitado', () => {
  it('entende vírgula, ponto e milhar', () => {
    expect(normalizePrice('24,90')).toBe('24.90');
    expect(normalizePrice('24.9')).toBe('24.90');
    expect(normalizePrice('1.234,50')).toBe('1234.50');
    expect(normalizePrice('R$ 9')).toBe('9.00');
    expect(normalizePrice('')).toBeNull();
    expect(normalizePrice('abc')).toBeNull();
  });
});
