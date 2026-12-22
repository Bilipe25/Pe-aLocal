import type { PrismaClient } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ send: vi.fn(), revoke: vi.fn() }));

vi.mock('@/server/services/web-push-sender', () => ({
  sendWebPushNotification: mocks.send,
  webPushFailure: (error: { statusCode?: number }) => ({
    statusCode: error.statusCode ?? null,
    revoked: error.statusCode === 410,
  }),
}));
vi.mock('@/server/services/web-push-revocation.service', () => ({
  revokeWebPushSubscription: mocks.revoke,
}));

import { notifyStaffAboutDiningRequest } from '@/server/services/dining-request-push.service';

const storeId = '00000000-0000-4000-8000-000000000001';
const eventId = '00000000-0000-4000-8000-000000000002';
const requestId = '00000000-0000-4000-8000-000000000003';
const message = {
  schemaVersion: 1,
  stream: 'OPERATIONAL',
  eventId,
};

function association(device: string, active = true) {
  return {
    storeId,
    webPushSubscriptionId: device,
    disabledAt: null,
    membership: {
      isActive: active,
      role: 'ATTENDANT',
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

function database(event: Record<string, unknown> = {}, open = true) {
  return {
    operationalOutboxEvent: {
      findUnique: vi.fn().mockResolvedValue({
        eventType: 'DINING_REQUEST_OPENED',
        status: 'PENDING',
        attempts: 0,
        tenantId: 'tenant-1',
        storeId,
        aggregateId: '00000000-0000-4000-8000-000000000004',
        ...event,
      }),
    },
    diningTableServiceRequest: {
      findFirst: vi.fn().mockResolvedValue(
        open
          ? {
              id: requestId,
              type: 'BILL',
              diningTableSession: { diningTable: { label: 'Mesa 04' } },
            }
          : null,
      ),
    },
    storeStaffPushSubscription: {
      findMany: vi
        .fn()
        .mockResolvedValue([association('d1'), association('d1'), association('d2', false)]),
    },
  } as unknown as PrismaClient;
}

describe('push de chamado da mesa', () => {
  beforeEach(() => vi.clearAllMocks());

  it('avisa uma vez cada aparelho autorizado e abre o Salão da loja', async () => {
    await expect(notifyStaffAboutDiningRequest(database(), {} as never, message)).resolves.toEqual({
      sent: 1,
    });
    expect(mocks.send).toHaveBeenCalledOnce();
    const { payload } = mocks.send.mock.calls[0][1];
    expect(payload.notification.title).toBe('Mesa 04 pediu a conta');
    expect(payload.pedidolocal).toMatchObject({
      type: 'dining-request',
      relativeUrl: `/dashboard/dining-room/open?store=${storeId}`,
    });
  });

  it('não repete em nova tentativa, outro evento ou chamado já atendido', async () => {
    for (const db of [
      database({ attempts: 1 }),
      database({ status: 'PROCESSED' }),
      database({ eventType: 'DINING_SESSION_CLOSED' }),
      database({}, false),
    ]) {
      await expect(notifyStaffAboutDiningRequest(db, {} as never, message)).resolves.toEqual({
        sent: 0,
      });
    }
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it('remove o aparelho que cancelou as notificações', async () => {
    mocks.send.mockRejectedValueOnce({ statusCode: 410 });
    await expect(notifyStaffAboutDiningRequest(database(), {} as never, message)).resolves.toEqual({
      sent: 0,
    });
    expect(mocks.revoke).toHaveBeenCalledOnce();
  });
});
