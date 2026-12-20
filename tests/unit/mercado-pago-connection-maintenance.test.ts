import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  findMany: vi.fn(),
  findUnique: vi.fn(),
  updateConnections: vi.fn(),
  updateAlerts: vi.fn(),
  recordAlert: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/server/auth', () => ({
  requireAuthenticatedUser: vi.fn(),
  requireTenantStoreAccess: vi.fn(),
}));
vi.mock('@/server/database/client', () => ({
  getDb: () => ({
    storePaymentProviderConnection: {
      findMany: mocks.findMany,
      findUnique: mocks.findUnique,
      updateMany: mocks.updateConnections,
    },
    paymentProviderAlert: { updateMany: mocks.updateAlerts },
  }),
}));
vi.mock('@/lib/mercado-pago/config', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/mercado-pago/config')>()),
  getMercadoPagoConfig: () => ({
    clientId: 'client-id',
    clientSecret: 'client-secret',
    encryptionKey: 'encryption-key',
    oauthEnvironment: 'production',
  }),
}));
vi.mock('@/server/services/payment-provider-alert.service', () => ({
  recordPaymentProviderAlert: mocks.recordAlert,
}));

import { maintainMercadoPagoConnections } from '@/server/services/mercado-pago-connection.service';

describe('manutenção das conexões Mercado Pago', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.updateConnections.mockResolvedValue({ count: 1 });
  });

  it('procura tokens que vencem em 30 dias e conexões em ERROR depois da espera', async () => {
    mocks.findMany.mockResolvedValue([]);
    const now = new Date('2026-12-20T12:00:00.000Z');

    await expect(maintainMercadoPagoConnections({ now })).resolves.toEqual({
      checked: 0,
      refreshed: 0,
      failed: 0,
    });

    const where = mocks.findMany.mock.calls[0]![0].where;
    expect(where.OR).toEqual([
      { status: 'ACTIVE', tokenExpiresAt: { lte: new Date('2027-01-19T12:00:00.000Z') } },
      { status: 'ERROR', updatedAt: { lte: new Date('2026-12-20T11:50:00.000Z') } },
    ]);
  });

  it('deixa um alerta urgente para a loja quando é preciso reconectar', async () => {
    const candidate = { id: 'connection-1', tenantId: 'tenant-1', storeId: 'store-1' };
    mocks.findMany.mockResolvedValue([candidate]);
    // Sem refresh token: a renovação exige nova autorização.
    mocks.findUnique
      .mockResolvedValueOnce({
        ...candidate,
        status: 'ACTIVE',
        accessTokenCiphertext: 'cipher',
        accessTokenIv: 'iv',
        refreshTokenCiphertext: null,
        refreshTokenIv: null,
        tokenExpiresAt: new Date(),
      })
      .mockResolvedValueOnce({ ...candidate, status: 'ACTIVE' })
      .mockResolvedValueOnce({ status: 'REAUTH_REQUIRED' });

    await expect(maintainMercadoPagoConnections()).resolves.toEqual({
      checked: 1,
      refreshed: 0,
      failed: 1,
    });
    expect(mocks.recordAlert).toHaveBeenLastCalledWith({
      code: 'CONNECTION_REAUTH_REQUIRED',
      priority: 'CRITICAL',
      tenantId: 'tenant-1',
      storeId: 'store-1',
    });
  });
});
