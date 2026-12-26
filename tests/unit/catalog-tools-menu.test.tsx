import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { CatalogToolsBar } from '@/features/catalog/components/catalog-tools';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));
vi.mock('@/features/catalog/catalog-tools-actions', () => ({
  applyCatalogTemplateAction: vi.fn(),
  bulkAdjustPricesAction: vi.fn(),
  importCatalogAction: vi.fn(),
  listStoreOptionsByNameAction: vi.fn(async () => ({ success: true, data: [] })),
  setOptionAvailabilityByNameAction: vi.fn(),
}));
vi.mock('@/features/ai/components/ai-menu-import', () => ({
  AiMenuImportTool: ({ open }: { open: boolean }) =>
    open ? <div role="dialog" aria-label="Importar com IA" /> : null,
}));

function menuItems(trigger: string) {
  fireEvent.click(screen.getByRole('button', { name: trigger }));
  return within(screen.getByRole('menu'))
    .getAllByRole('menuitem')
    .map((item) => item.textContent);
}

const props = {
  storeId: 'store-1',
  categories: [],
  products: [],
  canManageCatalog: true,
  canManageAvailability: true,
};

describe('barra de ferramentas do Catálogo', () => {
  it('agrupa as ferramentas num menu e a IA num botão próprio', () => {
    render(<CatalogToolsBar {...props} aiAvailable />);

    const tools = menuItems('Ferramentas');
    expect(tools.join(' ')).toContain('Reajustar preços');
    expect(tools.join(' ')).toContain('Pausar adicional');
    expect(tools.join(' ')).toContain('Importar planilha');
    expect(tools.join(' ')).toContain('Usar modelo');
    expect(tools.join(' ')).not.toContain('Revisar cardápio');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();

    const ai = menuItems('IA');
    expect(ai).toHaveLength(3);
    ['Importar cardápio', 'Revisar cardápio', 'Escrever descrições'].forEach((label, index) =>
      expect(ai[index]?.startsWith(label)).toBe(true),
    );
    const links = within(screen.getByRole('menu')).getAllByRole('menuitem');
    expect(links[2]).toHaveAttribute('href', '/dashboard/catalog/review#descricoes-ia');
  });

  it('abre a importação com IA a partir do menu', () => {
    render(<CatalogToolsBar {...props} aiAvailable />);
    fireEvent.click(screen.getByRole('button', { name: 'IA' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Importar cardápio/ }));
    expect(screen.getByRole('dialog', { name: 'Importar com IA' })).toBeInTheDocument();
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('sem IA, esconde o botão e leva a revisão para Ferramentas', () => {
    render(<CatalogToolsBar {...props} />);
    expect(screen.queryByRole('button', { name: 'IA' })).toBeNull();
    expect(menuItems('Ferramentas').join(' ')).toContain('Revisar cardápio');
  });

  it('quem só pausa adicionais vê apenas essa ferramenta', () => {
    render(<CatalogToolsBar {...props} canManageCatalog={false} aiAvailable />);
    expect(screen.queryByRole('button', { name: 'IA' })).toBeNull();
    const tools = menuItems('Ferramentas');
    expect(tools).toHaveLength(1);
    expect(tools[0]).toContain('Pausar adicional');
  });

  it('navega pelos itens com as setas', () => {
    render(<CatalogToolsBar {...props} aiAvailable />);
    fireEvent.click(screen.getByRole('button', { name: 'Ferramentas' }));
    const items = within(screen.getByRole('menu')).getAllByRole('menuitem');
    expect(items[0]).toHaveFocus();
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'ArrowDown' });
    expect(items[1]).toHaveFocus();
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'ArrowUp' });
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'ArrowUp' });
    expect(items.at(-1)).toHaveFocus();
  });
});
