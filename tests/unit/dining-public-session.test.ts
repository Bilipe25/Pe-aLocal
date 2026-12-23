import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  getDiningSessionOrderingHref,
  getDiningVisit,
  getPublicDiningSession,
} from '@/server/services/dining-table-session.service';

const mocks = vi.hoisted(() => ({ findUnique: vi.fn(), findOrders: vi.fn() }));

vi.mock('@/server/database/client', () => ({
  getDb: () => ({
    diningTableSession: { findUnique: mocks.findUnique },
    order: { findMany: mocks.findOrders },
  }),
}));

describe('capability pública da sessão', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.findOrders.mockResolvedValue([
      {
        id: 'order-a',
        orderNumber: 41,
        status: 'DELIVERED',
        paymentStatus: 'PAID',
        total: 2_000,
        customerName: 'não pode vazar',
        publicToken: 'não pode vazar',
        items: [{ productName: 'não pode vazar' }],
      },
      { id: 'order-b', orderNumber: 42, status: 'READY', paymentStatus: 'PENDING', total: 3_500 },
    ]);
    mocks.findUnique.mockResolvedValue({
      id: 'session-a',
      tenantId: 'tenant-a',
      storeId: 'store-a',
      publicToken: 'S'.repeat(43),
      status: 'OPEN',
      version: 4,
      diningTable: {
        id: 'table-12',
        label: 'Mesa 12',
        publicToken: 'Q'.repeat(43),
        isActive: true,
      },
      store: {
        name: 'Hamburgueria do João',
        slug: 'hamburgueria-do-joao',
        entitlement: { dineInQrEnabled: true },
      },
      serviceRequests: [{ type: 'ASSISTANCE' }],
      customerName: 'não pode vazar',
      phone: 'não pode vazar',
      payment: { status: 'PAID' },
    });
  });

  it('mostra os totais da mesa e nunca expõe itens, nomes ou códigos', async () => {
    const dto = await getPublicDiningSession('S'.repeat(43));
    expect(dto).toEqual({
      state: 'OPEN',
      tableLabel: 'Mesa 12',
      storeName: 'Hamburgueria do João',
      storeSlug: 'hamburgueria-do-joao',
      continueOrderingHref: `/q/s/${'S'.repeat(43)}/menu`,
      publicOperationsEnabled: true,
      assistanceRequested: true,
      billRequested: false,
      bill: {
        totalCents: 5_500,
        paidCents: 2_000,
        pendingCents: 3_500,
        orders: [
          { id: 'order-a', orderNumber: 41, status: 'DELIVERED', paid: true, totalCents: 2_000 },
          { id: 'order-b', orderNumber: 42, status: 'READY', paid: false, totalCents: 3_500 },
        ],
      },
    });
    expect(JSON.stringify(dto)).not.toMatch(/customer|phone|payment|vazar|items/iu);
  });

  it('informa a mesa atual do atendimento e encerra a visita quando ele fecha', async () => {
    await expect(getDiningVisit('S'.repeat(43))).resolves.toMatchObject({
      state: 'OPEN',
      tableLabel: 'Mesa 12',
      tableToken: 'Q'.repeat(43),
      cartScopeId: expect.stringMatching(/^store-a:dine:/u),
    });
    mocks.findUnique.mockResolvedValue({ status: 'CLOSED' });
    await expect(getDiningVisit('S'.repeat(43))).resolves.toEqual({ state: 'ENDED' });
    await expect(getDiningVisit('curto')).resolves.toEqual({ state: 'ENDED' });
  });

  it('resolve o QR atual somente no salto server-side para novo pedido', async () => {
    await expect(getDiningSessionOrderingHref('S'.repeat(43))).resolves.toBe(
      `/q/${'Q'.repeat(43)}`,
    );
    expect((await getPublicDiningSession('S'.repeat(43))).continueOrderingHref).not.toContain(
      'Q'.repeat(43),
    );
  });
});
