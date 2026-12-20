import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { completeMercadoPagoOAuth } from '@/server/services/mercado-pago-connection.service';

const mocks = vi.hoisted(() => ({
  upsert: vi.fn(),
  fetch: vi.fn(),
}));

vi.mock('@/server/auth', () => ({
  requireAuthenticatedUser: async () => ({ tenantId: 'tenant', userId: 'owner' }),
}));
vi.mock('@/lib/mercado-pago/crypto', () => ({
  sha256Hex: async () => 'state-hash',
  credentialAad: () => 'aad',
  decryptCredential: async () => 'verifier',
  encryptCredential: async () => ({ ciphertext: 'encrypted', iv: 'iv' }),
}));
vi.mock('@/server/database/client', () => ({
  getDb: () => ({
    paymentProviderOAuthAttempt: {
      findUnique: async () => ({
        id: 'attempt',
        tenantId: 'tenant',
        storeId: 'store',
        initiatedById: 'owner',
        returnPath: '/dashboard/stores/store/payments',
        expiresAt: new Date(Date.now() + 60000),
        codeVerifierCiphertext: 'encrypted',
        codeVerifierIv: 'iv',
        store: { entitlement: { onlinePaymentsEnabled: true } },
      }),
      updateMany: async () => ({ count: 1 }),
    },
    $transaction: (run: (tx: unknown) => unknown) =>
      run({
        storePaymentProviderConnection: { upsert: mocks.upsert },
        auditLog: { create: vi.fn() },
        paymentProviderAlert: { updateMany: vi.fn() },
      }),
  }),
}));

const token = {
  access_token: 'APP_USR-test-seller',
  refresh_token: 'refresh',
  expires_in: 15552000,
  scope: 'read write offline_access',
  user_id: 123,
};

describe('reconexão do vendedor Mercado Pago no staging', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv('APP_ENV', 'staging');
    vi.stubEnv('MERCADO_PAGO_ENABLED', 'true');
    vi.stubEnv('MERCADO_PAGO_CLIENT_ID', 'client');
    vi.stubEnv('MERCADO_PAGO_CLIENT_SECRET', 'secret');
    vi.stubEnv('MERCADO_PAGO_REDIRECT_URI', 'https://example.test/callback');
    vi.stubEnv('MERCADO_PAGO_WEBHOOK_SECRET', 'secret');
    vi.stubEnv('MERCADO_PAGO_CREDENTIAL_ENCRYPTION_KEY', 'key');
    vi.stubGlobal('fetch', mocks.fetch);
    mocks.upsert.mockResolvedValue({ id: 'connection' });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it.each([
    [undefined, true],
    [true, true],
    [false, false],
  ] as const)(
    'reconecta com live_mode=%s e só libera OAuth para Pix com false explícito',
    async (mode, liveMode) => {
      mocks.fetch
        .mockResolvedValueOnce(Response.json({ ...token, live_mode: mode }))
        .mockResolvedValueOnce(Response.json({ id: 123, tags: ['test_user'] }));
      await expect(completeMercadoPagoOAuth('state', 'code')).resolves.toEqual({
        returnPath: '/dashboard/stores/store/payments',
      });
      expect(JSON.parse(mocks.fetch.mock.calls[0][1].body)).not.toHaveProperty('test_token');
      const saved = mocks.upsert.mock.calls[0][0];
      for (const data of [saved.create, saved.update]) {
        expect(data).toMatchObject({ status: 'ACTIVE', providerUserId: '123', liveMode });
      }
    },
  );

  it.each([
    [123, [], 'environment_mismatch'],
    [456, ['test_user'], 'invalid_response'],
  ] as const)('não salva um perfil incompatível sem live_mode (%s)', async (id, tags, reason) => {
    mocks.fetch
      .mockResolvedValueOnce(Response.json(token))
      .mockResolvedValueOnce(Response.json({ id, tags }));
    await expect(completeMercadoPagoOAuth('state', 'code')).rejects.toMatchObject({ reason });
    expect(mocks.upsert).not.toHaveBeenCalled();
  });
});
