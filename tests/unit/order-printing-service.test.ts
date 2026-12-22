import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  settings: vi.fn(),
  updateSettings: vi.fn(),
  orders: vi.fn(),
  order: vi.fn(),
  reserve: vi.fn(),
  ticket: vi.fn(),
}));
vi.mock('@/server/database/client', () => ({
  getDb: () => ({
    storePrintSettings: { findFirst: mocks.settings, updateMany: mocks.updateSettings },
    order: { findMany: mocks.orders, findFirst: mocks.order },
    orderPrintJob: { createManyAndReturn: mocks.reserve },
  }),
}));
vi.mock('@/server/services/order-ticket.service', () => ({ getOrderTicket: mocks.ticket }));

import { BusinessRuleError } from '@/server/errors';
import {
  claimNextPrint,
  getPrintAlerts,
  reservePosTicket,
  savePrintSettings,
} from '@/server/services/order-printing.service';

const scope = {
  tenantId: 'tenant-1',
  storeId: 'store-1',
  storeName: 'Loja',
  timeZone: 'America/Fortaleza',
  tenantRole: 'ATTENDANT' as const,
  autoPrintIncluded: true,
};
const settings = {
  id: 'settings-1',
  autoPrintEnabled: true,
  kitchenCopy: true,
  courierCopy: true,
  paperWidthMm: 58,
  autoPrintSince: new Date(Date.now() - 3_600_000),
  stationId: 'station-1',
  stationName: 'Caixa',
  stationSeenAt: new Date(),
};
const accepted = (id: string) => ({
  id,
  orderNumber: 1,
  status: 'CONFIRMED',
  modality: 'DELIVERY',
  acceptedAt: new Date(Date.now() - 60_000),
  preparingAt: null,
  scheduledFor: null,
  printJobs: [],
});

describe('fila de impressão', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.settings.mockResolvedValue(settings);
    mocks.ticket.mockImplementation(async (_context, id) => ({ id }));
  });

  it('só entrega pedidos ao computador escolhido', async () => {
    expect(await claimNextPrint(scope, 'station-2')).toEqual({ state: 'NOT_STATION' });
    expect(mocks.orders).not.toHaveBeenCalled();
  });

  it('pula a via que outro já reservou e imprime o próximo pedido', async () => {
    mocks.orders.mockResolvedValue([accepted('order-1'), accepted('order-2')]);
    mocks.reserve.mockResolvedValueOnce([]).mockResolvedValueOnce([{ copy: 'COURIER' }]);
    expect(await claimNextPrint(scope, 'station-1')).toEqual({
      state: 'PRINT',
      copies: ['COURIER'],
      paperWidth: '58',
      ticket: { id: 'order-2' },
    });
    expect(mocks.reserve.mock.calls[0][0].skipDuplicates).toBe(true);
    expect(mocks.orders.mock.calls[0][0].where).toMatchObject({
      tenantId: 'tenant-1',
      storeId: 'store-1',
    });
  });

  it('sem o recurso no plano não consulta nem imprime sozinho, mas o PDV continua', async () => {
    const without = { ...scope, autoPrintIncluded: false };
    expect(await claimNextPrint(without, 'station-1')).toEqual({ state: 'PAUSED' });
    expect((await getPrintAlerts(without)).enabled).toBe(false);
    expect(await reservePosTicket(without, 'order-1')).toEqual({ print: true });
    expect(mocks.settings).not.toHaveBeenCalled();
    await expect(
      savePrintSettings(
        { ...without, userId: 'user-1' },
        { autoPrintEnabled: true, copies: 'BOTH', paperWidth: '80' },
      ),
    ).rejects.toBeInstanceOf(BusinessRuleError);
  });

  it('PDV não repete a comanda que já saiu', async () => {
    mocks.order.mockResolvedValue({ id: 'order-1' });
    mocks.reserve.mockResolvedValue([]);
    expect(await reservePosTicket(scope, 'order-1')).toEqual({ print: false });
  });
});
