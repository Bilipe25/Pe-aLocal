import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ save: vi.fn(), station: vi.fn(), print: vi.fn() }));
vi.mock('@/features/printing/actions', () => ({
  savePrintSettingsAction: mocks.save,
  setPrintStationAction: mocks.station,
}));
vi.mock('@/features/printing/thermal-print', () => ({ printThermal: mocks.print }));

import { readPrintFit } from '@/features/printing/paper';
import { PrintSettingsForm } from '@/features/printing/print-settings-form';
import { readPrintStation } from '@/features/printing/print-station';
import type { PrintSettingsDTO } from '@/types/order-printing';

let server: PrintSettingsDTO;

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  };
}

function open(autoPrintIncluded = true) {
  render(
    <PrintSettingsForm
      storeId="store-1"
      initialSettings={server}
      autoPrintIncluded={autoPrintIncluded}
      panelUrl="https://exemplo.test/dashboard/orders"
    />,
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('localStorage', memoryStorage());
  server = { autoPrintEnabled: false, copies: 'BOTH', paperWidth: '80', station: null };
  mocks.print.mockResolvedValue(true);
  mocks.save.mockImplementation(async (_store, input) => {
    server = { ...server, ...input };
    return { success: true, data: server };
  });
  mocks.station.mockImplementation(async (_store, input) => {
    server = {
      ...server,
      station: { id: input.stationId, name: input.name, seenAt: null, online: true },
    };
    return { success: true, data: server };
  });
});
afterEach(() => vi.unstubAllGlobals());

it('salva o papel na hora, sem botão Salvar', async () => {
  open();
  fireEvent.click(screen.getByLabelText(/58 mm/));
  await waitFor(() =>
    expect(mocks.save).toHaveBeenCalledWith('store-1', {
      autoPrintEnabled: false,
      copies: 'BOTH',
      paperWidth: '58',
    }),
  );
  await waitFor(() => expect(screen.getByLabelText(/58 mm/)).toBeChecked());
});

it('um botão escolhe o computador e liga a impressão', async () => {
  open();
  expect(screen.queryByRole('switch')).toBeNull();
  fireEvent.change(screen.getByLabelText('Nome deste computador'), { target: { value: 'Caixa' } });
  fireEvent.click(screen.getByRole('button', { name: 'Ligar neste computador' }));
  expect(await screen.findByText(/Funcionando, é este computador/)).toBeInTheDocument();
  await waitFor(() => expect(screen.getByRole('switch')).toBeChecked());
  expect(readPrintStation('store-1')).toBe(mocks.station.mock.calls[0][1].stationId);
});

it('pergunta se o teste saiu certo e corrige a margem', async () => {
  open();
  fireEvent.click(screen.getByRole('button', { name: 'Imprimir teste' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Não' }));
  fireEvent.click(screen.getByRole('button', { name: 'Cortou nos lados' }));
  expect(readPrintFit()).toEqual({ largeText: false, margin: 1 });
  expect(mocks.print).toHaveBeenCalledTimes(2);
  fireEvent.click(await screen.findByRole('button', { name: 'Sim' }));
  expect(screen.getByText('Impressora pronta.')).toBeInTheDocument();
});

it('fora do plano, papel e teste continuam funcionando', async () => {
  server = { ...server, autoPrintEnabled: true };
  open(false);
  expect(screen.queryByRole('switch')).toBeNull();
  expect(screen.getByRole('link', { name: 'Ver planos' })).toBeInTheDocument();
  fireEvent.click(screen.getByLabelText(/58 mm/));
  await waitFor(() => expect(mocks.save.mock.calls[0][1].autoPrintEnabled).toBe(false));
});
