import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ getDb: vi.fn(), requireConsumerForStore: vi.fn() }));

vi.mock('server-only', () => ({}));
vi.mock('@/server/database/client', () => ({ getDb: mocks.getDb }));
vi.mock('@/server/services/consumer-auth.service', () => ({
  requireConsumerForStore: mocks.requireConsumerForStore,
}));

import { deleteConsumerAccount } from '@/server/services/consumer-account.service';

describe('excluir minha conta', () => {
  beforeEach(() => vi.clearAllMocks());

  it('apaga dados pessoais da conta, encerra sessões e desliga as fichas', async () => {
    mocks.requireConsumerForStore.mockResolvedValue({
      scope: { id: 'store-a', tenantId: 'tenant-a' },
      consumer: { identityId: 'identity-a' },
    });
    const tx = {
      $executeRaw: vi.fn().mockResolvedValue(1),
      customer: { updateMany: vi.fn().mockResolvedValue({ count: 2 }) },
      consumerFavorite: { deleteMany: vi.fn().mockResolvedValue({ count: 1 }) },
      consumerCommunicationPreference: { deleteMany: vi.fn().mockResolvedValue({ count: 1 }) },
      consumerEmailChangeRequest: { updateMany: vi.fn().mockResolvedValue({ count: 0 }) },
      consumerVerificationChallenge: { updateMany: vi.fn().mockResolvedValue({ count: 0 }) },
      consumerSession: { updateMany: vi.fn().mockResolvedValue({ count: 3 }) },
      consumerIdentity: { update: vi.fn().mockResolvedValue({}) },
    };
    mocks.getDb.mockReturnValue({
      $transaction: vi.fn(async (callback: (client: typeof tx) => unknown) => callback(tx)),
    });

    await deleteConsumerAccount({ storeSlug: 'loja-a', sessionToken: 'token' });

    expect(tx.customer.updateMany).toHaveBeenCalledWith({
      where: { consumerIdentityId: 'identity-a' },
      data: {
        consumerIdentityId: null,
        consumerIdentityLinkedAt: null,
        consumerIdentityLinkProof: null,
      },
    });
    expect(tx.consumerSession.updateMany).toHaveBeenCalledWith({
      where: { consumerIdentityId: 'identity-a', revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
    expect(tx.consumerIdentity.update).toHaveBeenCalledWith({
      where: { id: 'identity-a' },
      data: {
        emailNormalized: null,
        emailVerifiedAt: null,
        phoneNormalized: null,
        phoneVerifiedAt: null,
      },
    });
  });
});
