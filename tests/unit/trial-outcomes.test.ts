import { expect, it, vi } from 'vitest';
import { countTrialOutcomes } from '@/server/repositories/admin.repository';
const count = vi.hoisted(() => vi.fn());
vi.mock('@/server/database/client', () => ({ getDb: () => ({ storeSubscription: { count } }) }));

it('separa adesões recentes da conversão dos testes já encerrados', async () => {
  const now = new Date('2026-12-16T12:00:00Z');
  for (const value of [20, 12, 8, 10, 6]) count.mockResolvedValueOnce(value);
  expect(await countTrialOutcomes(now)).toEqual({
    started: 20,
    delivered: 12,
    paying: 8,
    finished: 10,
    converted: 6,
  });
  const createdAt = { gte: new Date(now.getTime() - 90 * 86400000), lte: now };
  expect(count.mock.calls[0][0].where).toEqual({ createdAt, trialEndsAt: { not: null } });
  expect(count.mock.calls[1][0].where.store.orders.some.status).toBe('DELIVERED');
  expect(count.mock.calls[3][0].where).toEqual({ createdAt, trialEndsAt: { lte: now } });
  expect(count.mock.calls[4][0].where).toEqual({
    createdAt,
    trialEndsAt: { lte: now },
    OR: [{ lastPaymentAt: { not: null } }, { store: { invoices: { some: { status: 'PAID' } } } }],
  });
});
