import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ save: vi.fn(), station: vi.fn() }));
vi.mock('@/features/printing/actions', () => ({
  savePrintSettingsAction: mocks.save,
  setPrintStationAction: mocks.station,
}));

import { PrintSettingsForm } from '@/features/printing/print-settings-form';
import { readPrintStation } from '@/features/printing/print-station';

const settings = {
  autoPrintEnabled: false,
  copies: 'BOTH' as const,
  paperWidth: '80' as const,
  station: null,
};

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
      initialSettings={settings}
      autoPrintIncluded={autoPrintIncluded}
      panelUrl="https://exemplo.test/dashboard/orders"
    />,
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('localStorage', memoryStorage());
});

it('começa desligada e salva vias e papel escolhidos', async () => {
  mocks.save.mockImplementation(async (_store, input) => ({
    success: true,
    data: { ...settings, ...input },
  }));
  open();
  expect(screen.getByRole('switch')).not.toBeChecked();
  fireEvent.click(screen.getByRole('switch'));
  fireEvent.click(screen.getByLabelText('Só cozinha'));
  fireEvent.click(screen.getByLabelText('58 mm'));
  fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
  await waitFor(() =>
    expect(mocks.save).toHaveBeenCalledWith('store-1', {
      autoPrintEnabled: true,
      copies: 'KITCHEN',
      paperWidth: '58',
    }),
  );
});

it('marca este navegador só depois que o servidor aceita', async () => {
  mocks.station.mockImplementation(async (_store, input) => ({
    success: true,
    data: {
      ...settings,
      station: { id: input.stationId, name: input.name, seenAt: null, online: true },
    },
  }));
  open();
  fireEvent.change(screen.getByLabelText('Nome deste computador'), { target: { value: 'Caixa' } });
  fireEvent.click(screen.getByRole('button', { name: 'Usar este computador' }));
  expect(await screen.findByText(/este computador\)/)).toBeInTheDocument();
  expect(readPrintStation('store-1')).toBe(mocks.station.mock.calls[0][1].stationId);
});

it('fora do plano, bloqueia só a automática', () => {
  open(false);
  expect(screen.getByRole('switch')).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Imprimir teste' })).toBeEnabled();
  expect(screen.queryByText('Computador que imprime')).toBeNull();
});
