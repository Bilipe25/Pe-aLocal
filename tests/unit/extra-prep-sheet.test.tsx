import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ExtraPrepSheet } from '@/features/stores/components/extra-prep-sheet';
import type { ExtraPrepDto } from '@/types/extra-prep';

const actions = vi.hoisted(() => ({ get: vi.fn(), apply: vi.fn(), end: vi.fn() }));
vi.mock('@/features/stores/extra-prep-actions', () => ({
  getExtraPrepAction: actions.get,
  applyExtraPrepAction: actions.apply,
  endExtraPrepAction: actions.end,
}));

const inHours = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();

function open(more: Partial<ExtraPrepDto> = {}) {
  const closesAt = inHours(5);
  const data: ExtraPrepDto = {
    timeZone: 'America/Maceio',
    min: 30,
    max: 40,
    extra: null,
    limits: { closesAt, hoursLimit: closesAt },
    zonesWithOwnTime: false,
    ...more,
  };
  actions.get.mockResolvedValue({ success: true, data });
  const onChanged = vi.fn();
  render(<ExtraPrepSheet storeId="store-1" open onOpenChange={vi.fn()} onChanged={onChanged} />);
  return onChanged;
}

describe('tela Mais tempo', () => {
  beforeEach(() => vi.clearAllMocks());

  it('mostra o que o cliente vai ver antes de aplicar', async () => {
    const onChanged = open();
    actions.apply.mockResolvedValue({ success: true, data: { minutes: 30, until: inHours(2) } });
    expect(await screen.findByText('30–40 min')).toBeVisible();
    expect(screen.getByText('50–60 min')).toBeVisible();
    expect(screen.queryByRole('button', { name: /Voltar ao normal/ })).toBeNull();

    fireEvent.click(screen.getByRole('radio', { name: '+30 min' }));
    fireEvent.click(screen.getByRole('radio', { name: '2 horas' }));
    expect(screen.getByText('60–70 min')).toBeVisible();
    expect(actions.apply).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar +30 min' }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(actions.apply).toHaveBeenCalledWith({
      storeId: 'store-1',
      minutes: 30,
      duration: 'HOUR_2',
    });
  });

  it('já ligado: parte do prazo atual, sem acumular, e deixa encerrar', async () => {
    const onChanged = open({ extra: { minutes: 20, until: inHours(1) } });
    actions.end.mockResolvedValue({ success: true, data: null });
    fireEvent.click(await screen.findByRole('radio', { name: '+10 min' }));
    expect(screen.getByText('50–60 min')).toBeVisible();
    expect(screen.getByText('40–50 min')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Voltar ao normal agora' }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
  });

  it('avisa quando o fechamento corta o tempo e quando há região com prazo próprio', async () => {
    const closesAt = inHours(0.5);
    open({ limits: { closesAt, hoursLimit: closesAt }, zonesWithOwnTime: true });
    expect(await screen.findByText(/quando a loja fecha/)).toBeVisible();
    expect(screen.getByText(/prazo próprio também recebem \+20 min/)).toBeVisible();
  });

  it('com a loja fechada explica e não oferece aplicar', async () => {
    open({ limits: null });
    expect(await screen.findByText(/A loja está fechada/)).toBeVisible();
    expect(screen.queryByRole('button', { name: /Aplicar/ })).toBeNull();
  });

  it('mostra o erro do servidor e mantém a tela aberta', async () => {
    const onChanged = open();
    actions.apply.mockResolvedValue({ success: false, error: { message: 'A loja fechou.' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Aplicar +20 min' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('A loja fechou.');
    expect(onChanged).not.toHaveBeenCalled();
  });
});
