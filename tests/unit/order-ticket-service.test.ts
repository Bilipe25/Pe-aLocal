import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ findFirst: vi.fn() }));
vi.mock('@/server/database/client', () => ({
  getDb: () => ({ order: { findFirst: mocks.findFirst } }),
}));

import { NotFoundError } from '@/server/errors';
import { getOrderTicket } from '@/server/services/order-ticket.service';

const context = {
  tenantId: 'tenant-1',
  storeId: 'store-1',
  storeName: 'Lanchonete',
  timeZone: 'America/Fortaleza',
  tenantRole: 'ATTENDANT' as const,
  permissionOverrides: {},
};
const row = {
  id: 'order-1',
  orderNumber: 42,
  status: 'CONFIRMED',
  modality: 'DELIVERY',
  diningTableLabelSnapshot: 'Mesa 1',
  diningTableSession: null,
  createdAt: new Date('2026-12-22T22:30:00Z'),
  scheduledFor: null,
  notes: null,
  customerName: 'Ana',
  customerPhone: '85900000000',
  deliveryAddress: 'Rua A, 1',
  deliveryStreet: 'Rua A',
  deliveryNumber: '1',
  deliveryComplement: 'Casa',
  deliveryNeighborhood: 'Centro',
  deliveryCity: 'Fortaleza',
  deliveryState: 'CE',
  deliveryPostalCode: null,
  deliveryReference: 'Portão azul',
  total: 1000,
  paymentMethod: 'CASH',
  paymentStatus: 'PENDING',
  changeFor: 2000,
  items: [],
};

describe('getOrderTicket', () => {
  beforeEach(() => mocks.findFirst.mockReset());

  it('procura só na loja da sessão e recusa pedido de outra loja', async () => {
    mocks.findFirst.mockResolvedValue(null);
    await expect(getOrderTicket(context, 'order-1')).rejects.toBeInstanceOf(NotFoundError);
    expect(mocks.findFirst.mock.calls[0][0].where).toEqual({
      id: 'order-1',
      tenantId: 'tenant-1',
      storeId: 'store-1',
    });
  });

  it('entrega referência e troco também ao atendente', async () => {
    mocks.findFirst.mockResolvedValue(row);
    const ticket = await getOrderTicket(context, 'order-1');
    expect(ticket.delivery).toMatchObject({
      complement: 'Casa',
      reference: 'Portão azul',
      changeFor: 2000,
    });
  });

  it('não devolve dados do cliente fora da entrega e usa a mesa atual', async () => {
    mocks.findFirst.mockResolvedValue({
      ...row,
      modality: 'DINE_IN',
      diningTableSession: { status: 'OPEN', diningTable: { label: 'Mesa 9' } },
    });
    const ticket = await getOrderTicket(context, 'order-1');
    expect(ticket.delivery).toBeNull();
    expect(ticket.tableLabel).toBe('Mesa 9');
    expect(JSON.stringify(ticket)).not.toContain('Ana');
  });
});
