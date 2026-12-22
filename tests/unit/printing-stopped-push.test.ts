import type { PrismaClient } from '@prisma/client';
import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ send: vi.fn(), revoke: vi.fn() }));
vi.mock('@/server/services/web-push-sender', () => ({
  sendWebPushNotification: mocks.send,
  webPushFailure: (error: { statusCode?: number }) => ({
    statusCode: error.statusCode,
    revoked: error.statusCode === 410,
  }),
}));
vi.mock('@/server/services/web-push-revocation.service', () => ({
  revokeWebPushSubscription: mocks.revoke,
}));

import { notifyStoresAboutStoppedPrinting } from '@/server/services/printing-stopped-push.service';

const storeId = '00000000-0000-4000-8000-000000000001';

function association(device: string, active = true) {
  return {
    storeId,
    webPushSubscriptionId: device,
    disabledAt: null,
    membership: {
      isActive: active,
      role: 'OWNER',
      tenant: { status: 'ACTIVE' },
      user: { isActive: true },
    },
    store: { isActive: true, name: 'Pizzaria' },
    subscription: {
      revokedAt: null,
      expirationTime: null,
      origin: 'https://pedidolocal.test',
      endpoint: `https://push.test/${device}`,
      p256dh: 'p',
      auth: 'a',
    },
  };
}

function database(claimed = 1) {
  return {
    $queryRaw: vi
      .fn()
      .mockResolvedValue([
        { id: 's1', tenantId: 't1', storeId, stationName: 'Caixa', stationAlertedAt: null },
      ]),
    storePrintSettings: { updateMany: vi.fn().mockResolvedValue({ count: claimed }) },
    storeStaffPushSubscription: {
      findMany: vi
        .fn()
        .mockResolvedValue([association('d1'), association('d1'), association('d2', false)]),
    },
  };
}

const run = (db: ReturnType<typeof database>) =>
  notifyStoresAboutStoppedPrinting(db as unknown as PrismaClient, {} as never);

beforeEach(() => vi.resetAllMocks());

it('avisa uma vez cada aparelho autorizado, dizendo qual computador abrir', async () => {
  expect(await run(database())).toEqual({ stores: 1, notified: 1, sent: 1 });
  const { payload } = mocks.send.mock.calls[0][1];
  expect(payload.notification.body).toContain('“Caixa”');
  expect(payload.pedidolocal).toMatchObject({
    type: 'printing-stopped',
    relativeUrl: '/dashboard/orders',
  });
});

it('não avisa se outra execução já marcou a loja', async () => {
  expect(await run(database(0))).toEqual({ stores: 1, notified: 0, sent: 0 });
  expect(mocks.send).not.toHaveBeenCalled();
});

it('desliga o aparelho que não existe mais', async () => {
  mocks.send.mockRejectedValue({ statusCode: 410 });
  expect((await run(database())).sent).toBe(0);
  expect(mocks.revoke).toHaveBeenCalledOnce();
});
