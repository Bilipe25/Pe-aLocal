import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ readiness: vi.fn() }));

vi.mock('server-only', () => ({}));
vi.mock('@/server/services/store-readiness.service', () => ({
  getStoreReadinessStateForTenant: mocks.readiness,
}));

import {
  getEffectiveStoreAvailabilityForTenant,
  getPublicStoreAvailabilityInputForTenant,
} from '@/server/services/store-availability.service';

const NOW = new Date('2027-02-01T15:00:00.000Z');
const PAST = new Date('2027-01-14T12:00:00.000Z');
const FUTURE = new Date('2027-03-01T12:00:00.000Z');

const DAYS = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];

function givenStore(subscription: unknown, tenantStatus = 'ACTIVE') {
  mocks.readiness.mockResolvedValue({
    readiness: { isReady: true },
    snapshot: {
      tenant: { status: tenantStatus },
      subscription,
      status: 'OPEN',
      isActive: true,
      timeZone: 'America/Sao_Paulo',
      openingHours: DAYS.map((dayOfWeek) => ({
        dayOfWeek,
        openTime: '00:00',
        closeTime: '23:59',
      })),
      scheduleExceptions: [],
      settings: null,
    },
  });
}

beforeEach(() => vi.clearAllMocks());

describe('fim do teste ou do período pago', () => {
  it.each([
    ['teste vencido', { trialEndsAt: PAST, paidThrough: null }],
    ['mensalidade vencida', { trialEndsAt: PAST, paidThrough: PAST }],
    ['assinatura sem datas', { trialEndsAt: null, paidThrough: null }],
    ['teste em andamento', { trialEndsAt: FUTURE, paidThrough: null }],
    ['loja sem assinatura', null],
  ])('não para a loja: %s', async (_name, subscription) => {
    givenStore(subscription);
    await expect(
      getEffectiveStoreAvailabilityForTenant('tenant-1', 'store-1', { now: NOW }),
    ).resolves.toMatchObject({ state: 'OPEN', acceptingOrders: true });
  });

  it('não envia a data de vencimento para a vitrine', async () => {
    givenStore({ trialEndsAt: FUTURE, paidThrough: null });
    const input = await getPublicStoreAvailabilityInputForTenant('tenant-1', 'store-1', {
      now: NOW,
    });
    expect(input).not.toHaveProperty('onHoldFrom');
  });

  it('estabelecimento suspenso continua sem receber pedidos', async () => {
    givenStore(null, 'SUSPENDED');
    await expect(
      getEffectiveStoreAvailabilityForTenant('tenant-1', 'store-1', { now: NOW }),
    ).resolves.toMatchObject({ acceptingOrders: false });
  });
});
