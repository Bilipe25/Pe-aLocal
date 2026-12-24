import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  settings: vi.fn(),
  updateSettings: vi.fn(),
  orders: vi.fn(),
  order: vi.fn(),
  reserve: vi.fn(),
  record: vi.fn(),
  ticket: vi.fn(),
  cancelledItems: vi.fn(),
  claimItems: vi.fn(),
}));
vi.mock('@/server/database/client', () => ({
  getDb: () => ({
    storePrintSettings: { findFirst: mocks.settings, updateMany: mocks.updateSettings },
    order: { findMany: mocks.orders, findFirst: mocks.order },
    orderPrintJob: {
      createManyAndReturn: mocks.reserve,
      updateManyAndReturn: mocks.record,
    },
    orderItemCancellation: {
      findMany: mocks.cancelledItems,
      updateManyAndReturn: mocks.claimItems,
    },
  }),
}));
vi.mock('@/server/services/order-ticket.service', () => ({ getOrderTicket: mocks.ticket }));

import { BusinessRuleError } from '@/server/errors';
import {
  claimNextPrint,
  getPrintAlerts,
  printManually,
  reservePosTicket,
  savePrintSettings,
} from '@/server/services/order-printing.service';

const scope = {
  tenantId: 'tenant-1',
  storeId: 'store-1',
  storeName: 'Loja',
  timeZone: 'America/Fortaleza',
  tenantRole: 'ATTENDANT' as const,
  permissionOverrides: {},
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
    mocks.orders.mockResolvedValue([]);
    mocks.order.mockResolvedValue({ id: 'order-1' });
    mocks.record.mockResolvedValue([]);
    mocks.cancelledItems.mockResolvedValue([]);
    mocks.ticket.mockImplementation(async (_context, id) => ({ id }));
  });

  it('só entrega pedidos ao computador escolhido', async () => {
    expect(await claimNextPrint(scope, 'station-2')).toEqual({ state: 'NOT_STATION' });
    expect(mocks.orders).not.toHaveBeenCalled();
  });

  it('pula a via que outro já reservou e imprime o próximo pedido', async () => {
    mocks.orders.mockImplementation(async ({ where }) =>
      where.status === 'CANCELLED' ? [] : [accepted('order-1'), accepted('order-2')],
    );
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
    mocks.reserve.mockResolvedValue([{ copy: 'KITCHEN' }]);
    expect(await reservePosTicket(without, { orderId: 'order-1', manual: false })).toEqual({
      print: true,
      reprint: false,
    });
    expect(mocks.settings).not.toHaveBeenCalled();
    await expect(
      savePrintSettings(
        { ...without, userId: 'user-1' },
        { autoPrintEnabled: true, copies: 'BOTH', paperWidth: '80' },
      ),
    ).rejects.toBeInstanceOf(BusinessRuleError);
  });

  it('PDV não repete a comanda que já saiu', async () => {
    mocks.reserve.mockResolvedValue([]);
    expect(await reservePosTicket(scope, { orderId: 'order-1', manual: false })).toEqual({
      print: false,
      reprint: false,
    });
    expect(mocks.record).not.toHaveBeenCalled();
    mocks.record.mockResolvedValue([{ copy: 'KITCHEN', printCount: 2 }]);
    expect(await reservePosTicket(scope, { orderId: 'order-1', manual: true })).toEqual({
      print: true,
      reprint: true,
    });
  });

  it('o papel de cancelado passa na frente dos pedidos novos', async () => {
    mocks.orders.mockImplementation(async ({ where }) =>
      where.status === 'CANCELLED' ? [{ id: 'order-9' }] : [accepted('order-1')],
    );
    mocks.reserve.mockResolvedValue([{ copy: 'CANCELLATION' }]);
    expect(await claimNextPrint(scope, 'station-1')).toMatchObject({
      state: 'PRINT',
      copies: ['CANCELLATION'],
      ticket: { id: 'order-9' },
    });
  });

  it('item de mesa cancelado sai uma vez, só com ele no papel', async () => {
    mocks.cancelledItems.mockResolvedValue([{ id: 'cancel-1', orderId: 'order-3' }]);
    mocks.claimItems.mockResolvedValueOnce([
      { id: 'cancel-1', productName: 'X-Bacon', quantity: 1, notes: 'Sem cebola' },
    ]);
    expect(await claimNextPrint(scope, 'station-1')).toMatchObject({
      copies: ['CANCELLATION'],
      ticket: {
        id: 'order-3',
        partialCancellation: true,
        items: [{ name: 'X-Bacon', quantity: 1, notes: 'Sem cebola' }],
      },
    });
    // Outro computador já pegou o papel: nada sai de novo.
    mocks.claimItems.mockResolvedValueOnce([]);
    expect(await claimNextPrint(scope, 'station-1')).not.toHaveProperty('ticket');
  });

  it('marca como reimpressão só a via que já tinha saído', async () => {
    mocks.ticket.mockResolvedValue({ id: 'order-1', status: 'PREPARING', delivery: {} });
    mocks.reserve.mockResolvedValue([{ copy: 'COURIER' }]);
    mocks.record.mockResolvedValue([{ copy: 'KITCHEN', printCount: 2 }]);
    const result = await printManually(scope, {
      orderId: 'order-1',
      copies: ['KITCHEN', 'COURIER'],
    });
    expect(result.reprints).toEqual(['KITCHEN']);
  });

  it('imprimir antes do aceite não conta: a comanda de verdade ainda precisa sair', async () => {
    mocks.ticket.mockResolvedValue({ id: 'order-1', status: 'PENDING', delivery: null });
    expect(await printManually(scope, { orderId: 'order-1', copies: ['KITCHEN'] })).toMatchObject({
      reprints: [],
    });
    expect(mocks.reserve).not.toHaveBeenCalled();
  });
});
