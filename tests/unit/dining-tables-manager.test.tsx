import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const actions = vi.hoisted(() => ({
  deleteDiningTableAction: vi.fn(),
  renameDiningTableAction: vi.fn(),
  reorderDiningTablesAction: vi.fn(),
}));
vi.mock('@/features/dining-tables/actions', () => actions);

import { DiningTablesManager } from '@/features/dining-tables/dining-tables-manager';

const table = (id: string, label: string, canDelete = false) => ({
  id,
  label,
  canDelete,
  publicToken: id.repeat(43).slice(0, 43),
  isActive: true,
  sortOrder: 0,
  version: 1,
});

function manager() {
  return render(
    <DiningTablesManager
      storeId="store-a"
      cardStore={{ name: 'Loja <A>', logoUrl: null, color: '#c2410c' }}
      enabled
      canManage
      acceptsPayment
      siteOrigin="https://example.org"
      initialTables={[table('b', 'Mesa 10'), table('a', 'Mesa 2', true)]}
    />,
  );
}

describe('cadastro de mesas', () => {
  beforeEach(() => vi.clearAllMocks());

  it('usa na tela o mesmo limite de 50 mesas do servidor', () => {
    manager();
    fireEvent.click(screen.getByRole('button', { name: '+ Criar mesas' }));
    fireEvent.change(screen.getByLabelText('Quantidade'), { target: { value: '51' } });
    expect(screen.getByRole('alert')).toHaveTextContent('Crie de 1 a 50 mesas por vez.');
    expect(screen.getByRole('button', { name: 'Criar 51 mesas' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Quantidade'), { target: { value: '1' } });
    expect(screen.getByRole('button', { name: 'Criar 1 mesa' })).toBeEnabled();
  });

  it('organiza por nome entendendo números e salva a lista completa', async () => {
    actions.reorderDiningTablesAction.mockResolvedValue({ success: true, data: {} });
    manager();
    fireEvent.click(screen.getByRole('button', { name: 'Organizar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Ordenar por nome' }));
    expect(screen.getByRole('button', { name: 'Subir Mesa 2' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Descer Mesa 2' }));
    fireEvent.click(screen.getByRole('button', { name: 'Subir Mesa 2' }));
    fireEvent.click(screen.getByRole('button', { name: 'Salvar ordem' }));
    await waitFor(() =>
      expect(actions.reorderDiningTablesAction).toHaveBeenCalledWith('store-a', {
        tableIds: ['a', 'b'],
      }),
    );
  });

  it('só oferece excluir para mesa sem histórico', async () => {
    actions.deleteDiningTableAction.mockResolvedValue({ success: true, data: {} });
    manager();
    const remove = screen.getAllByText('Excluir');
    expect(remove).toHaveLength(1);
    fireEvent.click(remove[0]!);
    fireEvent.click(await screen.findByRole('button', { name: 'Excluir mesa' }));
    await waitFor(() => expect(screen.queryByText('Mesa 2')).not.toBeInTheDocument());
    expect(actions.deleteDiningTableAction).toHaveBeenCalledWith('store-a', {
      tableId: 'a',
      expectedVersion: 1,
    });
  });

  it('avisa que a placa ficou com o nome antigo e imprime só a mesa renomeada', async () => {
    const print = vi.fn();
    vi.stubGlobal('print', print);
    actions.renameDiningTableAction.mockResolvedValue({
      success: true,
      data: { table: { label: 'Varanda', version: 2 } },
    });
    manager();
    fireEvent.click(screen.getAllByRole('button', { name: 'Renomear' })[1]!);
    fireEvent.change(screen.getByLabelText('Novo nome'), { target: { value: 'Varanda' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(await screen.findByText('A placa ficou desatualizada')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Imprimir e substituir placa' }));
    await waitFor(() => expect(print).toHaveBeenCalledOnce());
    const sheet = document.querySelector('body > .dining-print-root')!;
    expect(sheet).toHaveAttribute('data-format', 'A6');
    // “A6” não existe como nome de página no CSS: precisa ir em milímetros.
    expect(sheet.querySelector('style')).toHaveTextContent('size: 105mm 148mm');
    expect(sheet.querySelectorAll('h3')).toHaveLength(1);
    expect(sheet.querySelector('h3')).toHaveTextContent('Varanda');
    fireEvent(window, new Event('afterprint'));
    await waitFor(() => expect(document.querySelector('.dining-print-root')).toBeNull());
  });
});
