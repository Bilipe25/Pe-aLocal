import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ send: vi.fn(), revoke: vi.fn() }));

vi.mock('@/server/services/web-push-sender', () => ({
  sendWebPushNotification: mocks.send,
  webPushFailure: (error: { statusCode?: number }) => ({
    statusCode: error.statusCode ?? null,
    message: 'push_http',
    revoked: error.statusCode === 410,
  }),
}));
vi.mock('@/server/services/web-push-revocation.service', () => ({
  revokeWebPushSubscription: mocks.revoke,
}));

import type { PrismaClient } from '@prisma/client';

import { notifyStoresAboutPaymentAlerts } from '@/server/services/payment-alert-push.service';

const storeId = '00000000-0000-4000-8000-000000000001';
const alertId = '00000000-0000-4000-8000-000000000009';

function association(id: string, device: string, active = true, role = 'OWNER') {
  return {
    id,
    storeId,
    webPushSubscriptionId: device,
    disabledAt: null,
    membership: {
      isActive: active,
      role,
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

function database(claimCount = 1) {
  return {
    paymentProviderAlert: {
      findMany: vi
        .fn()
        .mockResolvedValue([
          { id: alertId, code: 'CONNECTION_REAUTH_REQUIRED', tenantId: 'tenant-1', storeId },
        ]),
      updateMany: vi.fn().mockResolvedValue({ count: claimCount }),
    },
    storeStaffPushSubscription: {
      findMany: vi
        .fn()
        .mockResolvedValue([
          association('a1', 'device-1'),
          association('a2', 'device-1'),
          association('a3', 'device-2'),
          association('a4', 'device-3', false),
        ]),
    },
  };
}

const config = {} as never;

describe('push de alertas de pagamento para a loja', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.send.mockResolvedValue(undefined);
  });

  it('marca o alerta e avisa uma vez cada aparelho autorizado da loja', async () => {
    const db = database();
    const result = await notifyStoresAboutPaymentAlerts(db as unknown as PrismaClient, config, {
      now: new Date('2026-12-20T12:00:00Z'),
    });

    expect(db.paymentProviderAlert.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: 'OPEN',
          priority: 'CRITICAL',
          pushNotifiedAt: null,
          firstOccurredAt: { gte: new Date('2026-12-19T12:00:00Z') },
        }),
      }),
    );
    expect(db.paymentProviderAlert.updateMany).toHaveBeenCalledWith({
      where: { id: alertId, pushNotifiedAt: null },
      data: { pushNotifiedAt: new Date('2026-12-20T12:00:00Z') },
    });
    expect(mocks.send).toHaveBeenCalledTimes(2);
    const payload = mocks.send.mock.calls[0]![1].payload;
    expect(payload.pedidolocal).toMatchObject({
      audience: 'merchant',
      type: 'payment-alert',
      relativeUrl: `/dashboard/stores/${storeId}/payments`,
    });
    expect(payload.notification.title).toContain('Pizzaria');
    expect(result).toEqual({ alerts: 1, notified: 1, sent: 2 });
  });

  it('avisa proprietário e gerente, mas não atendente', async () => {
    const db = database();
    db.storeStaffPushSubscription.findMany.mockResolvedValue([
      association('a1', 'owner'),
      association('a2', 'manager', true, 'MANAGER'),
      association('a3', 'attendant', true, 'ATTENDANT'),
    ]);
    await notifyStoresAboutPaymentAlerts(db as unknown as PrismaClient, config);
    expect(mocks.send.mock.calls.map((call) => call[1].endpoint)).toEqual([
      'https://push.test/owner',
      'https://push.test/manager',
    ]);
  });

  it('não envia quando outra execução já marcou o alerta', async () => {
    const db = database(0);
    const result = await notifyStoresAboutPaymentAlerts(db as unknown as PrismaClient, config);
    expect(mocks.send).not.toHaveBeenCalled();
    expect(result.notified).toBe(0);
  });

  it('revoga o aparelho que o serviço de push diz não existir mais', async () => {
    mocks.send.mockRejectedValueOnce({ statusCode: 410 });
    const db = database();
    await notifyStoresAboutPaymentAlerts(db as unknown as PrismaClient, config);
    expect(mocks.revoke).toHaveBeenCalledWith(db, 'device-1', 'push_410', 410);
  });
});
