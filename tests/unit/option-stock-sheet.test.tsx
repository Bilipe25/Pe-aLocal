import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { OptionStockSheet } from '@/features/catalog/components/option-stock-sheet';
import type { OptionStockRowDto } from '@/types/option-stock';

const actions = vi.hoisted(() => ({ list: vi.fn(), pause: vi.fn(), resume: vi.fn() }));
vi.mock('@/features/catalog/option-stock-actions', () => ({
  listOptionStockAction: actions.list,
  pauseOptionsTodayAction: actions.pause,
  resumeOptionsAction: actions.resume,
}));

const until = '2026-12-27T21:00:00.000Z';
const row = (name: string, more: Partial<OptionStockRowDto> = {}): OptionStockRowDto => ({
  key: name.toLowerCase(),
  name,
  optionIds: [`${name}-1`],
  products: [{ id: 'p1', name: 'X-Burger' }],
  groups: ['Adicionais'],
  minPrice: 400,
  maxPrice: 400,
  until: null,
  ...more,
});
const bacon = row('Bacon', {
  optionIds: ['bacon-1', 'bacon-2'],
  products: [
    { id: 'p1', name: 'X-Burger' },
    { id: 'p2', name: 'X-Salada' },
  ],
});
let out: OptionStockRowDto[];
let available: OptionStockRowDto[];

function open() {
  const onChanged = vi.fn();
  render(<OptionStockSheet storeId="store-1" open onOpenChange={vi.fn()} onChanged={onChanged} />);
  return onChanged;
}

describe('tela Acabou hoje', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    out = [];
    available = [bacon, row('Ovo'), row('Ao ponto', { groups: ['Ponto da carne'], maxPrice: 0 })];
    actions.list.mockImplementation(async () => ({
      success: true,
      data: { timeZone: 'America/Fortaleza', out, available },
    }));
  });

  it('diz que são adicionais, com preço, grupo e em quantos produtos', async () => {
    open();
    const list = await screen.findByRole('region', { name: 'Disponíveis' });
    expect(screen.getByText(/Lista de adicionais/)).toBeVisible();
    expect(within(list).getByText(/4,00 · Adicionais · em 2 produtos/)).toBeVisible();
    expect(within(list).getByText(/Ponto da carne/)).toBeVisible();
    expect(screen.queryByRole('region', { name: 'Em falta' })).toBeNull();
  });

  it('busca pelo nome', async () => {
    open();
    await screen.findByRole('switch', { name: 'Bacon disponível' });
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'ov' } });
    expect(screen.getAllByRole('switch')).toHaveLength(1);
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'picles' } });
    expect(screen.getByText('Nenhum adicional com esse nome.')).toBeVisible();
  });

  it('desliga todos os iguais, avisa e deixa desfazer', async () => {
    actions.pause.mockImplementation(async () => {
      out = [{ ...bacon, until }];
      available = [row('Ovo')];
      return {
        success: true,
        data: { status: 'PAUSED', name: 'Bacon', optionIds: bacon.optionIds, until },
      };
    });
    actions.resume.mockResolvedValue({ success: true, data: { name: 'Bacon' } });
    const onChanged = open();
    fireEvent.click(await screen.findByRole('switch', { name: 'Bacon disponível' }));

    expect(await screen.findByText('Bacon saiu do cardápio')).toBeVisible();
    expect(actions.pause).toHaveBeenCalledWith({
      storeId: 'store-1',
      optionIds: ['bacon-1', 'bacon-2'],
      confirmed: false,
    });
    expect(await screen.findByRole('region', { name: 'Em falta' })).toBeVisible();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Desfazer' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Desfazer' }));
    await waitFor(() =>
      expect(actions.resume).toHaveBeenCalledWith({
        storeId: 'store-1',
        optionIds: ['bacon-1', 'bacon-2'],
        reason: 'UNDO',
      }),
    );
    expect(await screen.findByText('Bacon voltou ao cardápio')).toBeVisible();
    expect(onChanged).toHaveBeenCalledTimes(2);
  });

  it('"Já chegou" devolve antes da hora', async () => {
    out = [{ ...bacon, until }];
    actions.resume.mockResolvedValue({ success: true, data: { name: 'Bacon' } });
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Já chegou Bacon' }));
    await waitFor(() =>
      expect(actions.resume).toHaveBeenCalledWith(expect.objectContaining({ reason: 'ARRIVED' })),
    );
  });

  it('avisa quais produtos ficam sem opção antes de confirmar', async () => {
    actions.pause.mockResolvedValueOnce({
      success: true,
      data: { status: 'NEEDS_CONFIRMATION', name: 'Ao ponto', products: ['Picanha', 'Fraldinha'] },
    });
    open();
    fireEvent.click(await screen.findByRole('switch', { name: 'Ao ponto disponível' }));
    expect(await screen.findByText('Picanha')).toBeVisible();
    expect(screen.getByText('Fraldinha')).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: 'Voltar' }));
    expect(actions.pause).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('switch', { name: 'Ao ponto disponível' })).toBeChecked();
  });

  it('mostra o erro do servidor e não finge que desligou', async () => {
    actions.pause.mockResolvedValue({ success: false, error: { message: 'Sem permissão.' } });
    const onChanged = open();
    fireEvent.click(await screen.findByRole('switch', { name: 'Bacon disponível' }));
    expect(await screen.findByText('Sem permissão.')).toBeVisible();
    expect(screen.getByRole('switch', { name: 'Bacon disponível' })).toBeChecked();
    expect(onChanged).not.toHaveBeenCalled();
  });
});
