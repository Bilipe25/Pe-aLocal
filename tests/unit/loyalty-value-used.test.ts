import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  db: {} as Record<string, unknown>,
  requireContext: vi.fn(),
}));

vi.mock('@/server/database/client', () => ({ getDb: () => mocks.db }));
vi.mock('@/server/services/customer-relationship.service', () => ({
  refreshCustomerRelationshipSegments: vi.fn(),
}));
vi.mock('@/server/services/store-context.service', () => ({
  requireActiveStoreContext: mocks.requireContext,
}));

import { getCustomerReturnCampaignDashboard } from '@/server/services/customer-return-campaign.service';
import { getLoyaltyDashboard } from '@/server/services/loyalty.service';

// O mesmo prêmio: usado num pedido cancelado, num reembolsado e por fim num válido.
const adjustments = [
  { rewardId: 'reward-a', amount: 1_000, orderStatus: 'CANCELLED', paymentStatus: 'CANCELLED' },
  { rewardId: 'reward-a', amount: 900, orderStatus: 'DELIVERED', paymentStatus: 'REFUNDED' },
  { rewardId: 'reward-a', amount: 700, orderStatus: 'DELIVERED', paymentStatus: 'PAID' },
];

type AdjustmentQuery = {
  where: { order?: { status?: { not?: string }; paymentStatus?: { not?: string } } };
};

function sumFor({ where }: AdjustmentQuery) {
  return adjustments
    .filter(
      (adjustment) =>
        adjustment.orderStatus !== where.order?.status?.not &&
        adjustment.paymentStatus !== where.order?.paymentStatus?.not,
    )
    .reduce((total, adjustment) => total + adjustment.amount, 0);
}

function emptyModel() {
  return {
    findFirst: vi.fn().mockResolvedValue(null),
    findMany: vi.fn().mockResolvedValue([]),
    groupBy: vi.fn().mockResolvedValue([]),
    count: vi.fn().mockResolvedValue(0),
    updateMany: vi.fn().mockResolvedValue({ count: 0 }),
  };
}

describe('valor concedido em prêmios', () => {
  beforeEach(() => {
    mocks.requireContext.mockResolvedValue({
      session: { tenantId: 'tenant-a', userId: 'user-a', tenantRole: 'OWNER' },
      store: {
        id: 'store-a',
        name: 'Loja',
        timeZone: 'America/Fortaleza',
        entitlement: {
          loyaltyEnabled: true,
          consumerIdentityEnabled: true,
          customerRelationshipEnabled: true,
          loyaltyAdvancedRewardsEnabled: false,
        },
      },
    });
    mocks.db = {
      $queryRaw: vi.fn().mockResolvedValue([{ now: new Date('2026-12-27T12:00:00.000Z') }]),
      loyaltyProgram: emptyModel(),
      order: {
        aggregate: vi.fn().mockResolvedValue({ _avg: { subtotal: null }, _count: { _all: 0 } }),
      },
      loyaltyCycle: emptyModel(),
      loyaltyReward: emptyModel(),
      customerRelationshipSnapshot: emptyModel(),
      customerReturnCampaign: {
        ...emptyModel(),
        findMany: vi.fn().mockResolvedValue([{ id: 'campaign-a', audienceSize: 1 }]),
      },
      customerReturnCampaignRecipient: {
        ...emptyModel(),
        findMany: vi.fn().mockResolvedValue([{ campaignId: 'campaign-a', rewardId: 'reward-a' }]),
      },
      customerReturnCampaignOrder: emptyModel(),
      orderPriceAdjustment: {
        aggregate: vi.fn(async (query: AdjustmentQuery) => ({
          _sum: { amount: sumFor(query) },
          _count: { _all: 1 },
        })),
        groupBy: vi.fn(async (query: AdjustmentQuery) => [
          { sourceIdSnapshot: 'reward-a', _sum: { amount: sumFor(query) } },
        ]),
      },
    };
  });

  it('não soma pedido cancelado nem reembolsado na tela da Fidelidade', async () => {
    const { metrics } = await getLoyaltyDashboard();

    expect(metrics.benefitValueUsed).toBe(700);
  });

  it('não soma pedido cancelado nem reembolsado na campanha de retorno', async () => {
    const { campaigns } = await getCustomerReturnCampaignDashboard();

    expect(campaigns[0].metrics.benefitValueUsed).toBe(700);
  });
});
