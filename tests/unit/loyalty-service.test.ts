import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  getCheckoutLoyaltyRewards,
  processClaimedDeliveredOrders,
  processLoyaltyForOrder,
  queueExpiringLoyaltyNotifications,
  restoreLoyaltyRewardForCancelledOrder,
} from '@/server/services/loyalty.service';

function transaction() {
  return {
    order: {
      findFirst: vi.fn().mockResolvedValue({
        id: 'order-a',
        customer: {
          consumerIdentity: {
            id: 'identity-a',
            emailVerifiedAt: new Date(),
            phoneVerifiedAt: null,
          },
        },
      }),
      findMany: vi.fn().mockResolvedValue([]),
    },
    $executeRaw: vi.fn().mockResolvedValue(0),
    $queryRaw: vi
      .fn()
      .mockResolvedValue([
        { now: new Date('2026-08-28T12:00:00.000Z'), timeZone: 'America/Fortaleza' },
      ]),
    store: { findMany: vi.fn().mockResolvedValue([{ timeZone: 'America/Fortaleza' }]) },
    loyaltyContribution: {
      findFirst: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockResolvedValue({ id: 'contribution-a' }),
    },
    storeEntitlement: { findFirst: vi.fn().mockResolvedValue({ id: 'entitlement-a' }) },
    loyaltyProgram: {
      findFirst: vi.fn().mockResolvedValue({
        id: 'program-a',
        version: 1,
        requiredOrders: 5,
        rewardType: 'FIXED_DISCOUNT',
        rewardValue: 1_000,
        percentageBasisPoints: null,
        maximumDiscountValue: null,
        freeProductId: null,
        freeProductNameSnapshot: null,
        freeProductBaseValue: null,
        validityDays: null,
        minimumOrderValue: 3_000,
      }),
    },
    loyaltyCycle: {
      findFirst: vi.fn().mockResolvedValue({
        id: 'cycle-a',
        progress: 4,
        requiredOrders: 5,
        rewardType: 'FIXED_DISCOUNT',
        rewardValue: 1_000,
        percentageBasisPoints: null,
        maximumDiscountValue: null,
        freeProductId: null,
        freeProductNameSnapshot: null,
        freeProductBaseValue: null,
        validityDays: null,
        minimumOrderValue: 3_000,
      }),
      create: vi.fn(),
      update: vi.fn().mockResolvedValue({ id: 'cycle-a' }),
    },
    loyaltyReward: {
      create: vi.fn().mockResolvedValue({ id: 'reward-a', expiresAt: null }),
      findFirst: vi.fn().mockResolvedValue(null),
      findMany: vi.fn().mockResolvedValue([]),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    consumerCommunicationPreference: {
      findUnique: vi.fn().mockResolvedValue(null),
    },
    operationalOutboxEvent: {
      create: vi.fn().mockResolvedValue({ id: 'event-a' }),
      createMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
  };
}

describe('progressão da Fidelidade V1', () => {
  beforeEach(() => vi.restoreAllMocks());

  it('não credita um pedido abaixo do valor mínimo da cartela', async () => {
    const tx = transaction();
    const order = await tx.order.findFirst();
    const cycle = await tx.loyaltyCycle.findFirst();
    tx.order.findFirst.mockResolvedValue({ ...order, subtotal: 1_999 });
    tx.loyaltyCycle.findFirst.mockResolvedValue({ ...cycle, minimumEarningValue: 2_000 });
    const result = await processLoyaltyForOrder(tx as never, {
      tenantId: 'tenant-a',
      storeId: 'store-a',
      orderId: 'order-a',
    });
    expect(result).toEqual({ credited: false, reason: 'below_minimum' });
    expect(tx.loyaltyContribution.create).not.toHaveBeenCalled();
    expect(tx.loyaltyCycle.update).not.toHaveBeenCalled();
  });

  it('não credita um pedido sem identidade verificada', async () => {
    const tx = transaction();
    tx.order.findFirst.mockResolvedValueOnce(null);
    const result = await processLoyaltyForOrder(tx as never, {
      tenantId: 'tenant-a',
      storeId: 'store-a',
      orderId: 'order-a',
    });
    expect(result).toEqual({ credited: false, reason: 'identity_not_verified' });
    expect(tx.loyaltyContribution.create).not.toHaveBeenCalled();
  });

  it.each(['PENDING', 'CONFIRMED', 'PREPARING', 'READY', 'CANCELLED'])(
    'consulta somente DELIVERED e não credita um pedido %s',
    async () => {
      const tx = transaction();
      tx.order.findFirst.mockResolvedValueOnce(null);
      await processLoyaltyForOrder(tx as never, {
        tenantId: 'tenant-a',
        storeId: 'store-a',
        orderId: 'order-a',
      });
      expect(tx.order.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            tenantId: 'tenant-a',
            storeId: 'store-a',
            status: 'DELIVERED',
          }),
        }),
      );
      expect(tx.loyaltyContribution.create).not.toHaveBeenCalled();
    },
  );

  it('não credita quando a capability está desligada', async () => {
    const tx = transaction();
    tx.storeEntitlement.findFirst.mockResolvedValueOnce(null);
    const result = await processLoyaltyForOrder(tx as never, {
      tenantId: 'tenant-a',
      storeId: 'store-a',
      orderId: 'order-a',
    });
    expect(result).toEqual({ credited: false, reason: 'disabled' });
    expect(tx.loyaltyContribution.create).not.toHaveBeenCalled();
  });

  it('benefício já emitido continua resgatável com a Fidelidade fora do plano', async () => {
    const tx = transaction();
    tx.loyaltyReward.findMany.mockResolvedValueOnce([
      {
        id: 'reward-a',
        rewardType: 'FIXED_DISCOUNT',
        value: 1_000,
        percentageBasisPoints: null,
        maximumDiscountValue: null,
        freeProductId: null,
        freeProductNameSnapshot: null,
        freeProductBaseValue: null,
        minimumOrderValue: 3_000,
        expiresAt: null,
        createdAt: new Date('2026-08-01T12:00:00.000Z'),
      },
    ]);
    const rewards = await getCheckoutLoyaltyRewards(tx as never, {
      tenantId: 'tenant-a',
      storeId: 'store-a',
      consumerIdentityId: 'identity-a',
    });
    // Só a Conta do cliente é exigida; loyaltyEnabled não entra no filtro.
    expect(tx.storeEntitlement.findFirst).toHaveBeenCalledWith({
      where: { tenantId: 'tenant-a', storeId: 'store-a', consumerIdentityEnabled: true },
      select: { id: true },
    });
    expect(rewards.map((reward) => reward.id)).toEqual(['reward-a']);
  });

  it('não acumula para benefício avançado quando o plano não cobre mais', async () => {
    const tx = transaction();
    tx.storeEntitlement.findFirst.mockResolvedValueOnce({
      id: 'entitlement-a',
      loyaltyAdvancedRewardsEnabled: false,
    });
    tx.loyaltyProgram.findFirst.mockResolvedValueOnce({
      ...(await tx.loyaltyProgram.findFirst()),
      rewardType: 'PERCENT_DISCOUNT',
    });
    const result = await processLoyaltyForOrder(tx as never, {
      tenantId: 'tenant-a',
      storeId: 'store-a',
      orderId: 'order-a',
    });
    expect(result).toEqual({ credited: false, reason: 'disabled' });
    expect(tx.loyaltyContribution.create).not.toHaveBeenCalled();
  });

  it('incrementa um ciclo sem antecipar o benefício', async () => {
    const tx = transaction();
    tx.loyaltyCycle.findFirst.mockResolvedValueOnce({
      id: 'cycle-a',
      progress: 2,
      requiredOrders: 5,
      rewardValue: 1_000,
      minimumOrderValue: 3_000,
    });
    const result = await processLoyaltyForOrder(tx as never, {
      tenantId: 'tenant-a',
      storeId: 'store-a',
      orderId: 'order-a',
    });
    expect(tx.loyaltyCycle.update).toHaveBeenCalledWith({
      where: { id: 'cycle-a' },
      data: { progress: 3 },
    });
    expect(tx.loyaltyReward.create).not.toHaveBeenCalled();
    expect(result).toEqual({ credited: true, rewardCreated: false, progress: 3 });
  });

  it('trata repetição do mesmo pedido como idempotente', async () => {
    const tx = transaction();
    tx.loyaltyContribution.findFirst.mockResolvedValueOnce({ id: 'existing' });
    const result = await processLoyaltyForOrder(tx as never, {
      tenantId: 'tenant-a',
      storeId: 'store-a',
      orderId: 'order-a',
    });
    expect(result).toEqual({ credited: false, reason: 'already_credited' });
    expect(tx.loyaltyCycle.update).not.toHaveBeenCalled();
    expect(tx.loyaltyReward.create).not.toHaveBeenCalled();
  });

  it('conclui 5/5 e cria exatamente um benefício com o snapshot do ciclo', async () => {
    const tx = transaction();
    const result = await processLoyaltyForOrder(tx as never, {
      tenantId: 'tenant-a',
      storeId: 'store-a',
      orderId: 'order-a',
    });
    expect(tx.loyaltyContribution.create).toHaveBeenCalledOnce();
    expect(tx.loyaltyCycle.update).toHaveBeenCalledWith({
      where: { id: 'cycle-a' },
      data: expect.objectContaining({ progress: 5, status: 'COMPLETED' }),
    });
    expect(tx.loyaltyReward.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        cycleId: 'cycle-a',
        value: 1_000,
        minimumOrderValue: 3_000,
      }),
    });
    expect(tx.operationalOutboxEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        aggregateId: 'reward-a',
        eventType: 'LOYALTY_REWARD_EARNED',
      }),
      select: { id: true },
    });
    expect(result).toMatchObject({ credited: true, rewardCreated: true, rewardId: 'reward-a' });
  });

  describe('pedido reembolsado', () => {
    function refundedTx() {
      const tx = transaction();
      tx.order.findFirst.mockResolvedValue(null); // Não está mais pago.
      tx.loyaltyContribution.findFirst.mockResolvedValue({
        id: 'contribution-a',
        consumerIdentityId: 'identity-a',
        cycleId: 'cycle-a',
      });
      return Object.assign(tx, {
        loyaltyContributionReversal: { create: vi.fn().mockResolvedValue({ id: 'reversal-a' }) },
      });
    }
    const input = { tenantId: 'tenant-a', storeId: 'store-a', orderId: 'order-a' };

    it('tira um ponto da cartela e registra o estorno', async () => {
      const tx = refundedTx();

      await processLoyaltyForOrder(tx as never, input);

      expect(tx.loyaltyCycle.update).toHaveBeenCalledWith({
        where: { id: 'cycle-a' },
        data: { progress: { decrement: 1 } },
      });
      expect(tx.loyaltyContributionReversal.create).toHaveBeenCalledWith({
        data: {
          tenantId: 'tenant-a',
          storeId: 'store-a',
          contributionId: 'contribution-a',
          outcome: 'POINT_REMOVED',
          cycleId: 'cycle-a',
        },
      });
    });

    it('não estorna de novo quando o mesmo aviso se repete', async () => {
      const tx = refundedTx();
      tx.loyaltyContribution.findFirst
        .mockResolvedValueOnce({ consumerIdentityId: 'identity-a' })
        .mockResolvedValueOnce(null); // Outro processamento estornou enquanto esperava a trava.

      await processLoyaltyForOrder(tx as never, input);

      expect(tx.loyaltyCycle.update).not.toHaveBeenCalled();
      expect(tx.loyaltyContributionReversal.create).not.toHaveBeenCalled();
    });

    it('devolve o prêmio que o próprio pedido usou', async () => {
      const tx = refundedTx();
      tx.loyaltyReward.findFirst.mockResolvedValueOnce({ consumerIdentityId: 'identity-a' });

      await processLoyaltyForOrder(tx as never, input);

      expect(tx.loyaltyReward.updateMany).toHaveBeenLastCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ orderId: 'order-a' }),
          data: expect.objectContaining({ status: 'AVAILABLE', orderId: null }),
        }),
      );
    });

    it('não cobra um prêmio já usado', async () => {
      const tx = refundedTx();
      tx.loyaltyReward.findFirst
        .mockResolvedValueOnce(null) // Este pedido não usou prêmio.
        .mockResolvedValue({ id: 'reward-a', status: 'REDEEMED', expiresAt: null });

      await processLoyaltyForOrder(tx as never, input);

      expect(tx.loyaltyCycle.update).not.toHaveBeenCalled();
      expect(tx.loyaltyContributionReversal.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ outcome: 'KEPT' }),
      });
    });
  });

  it('restaura uma recompensa consumida quando o pedido é cancelado', async () => {
    const tx = transaction();
    await restoreLoyaltyRewardForCancelledOrder(tx as never, {
      tenantId: 'tenant-a',
      storeId: 'store-a',
      orderId: 'order-a',
    });
    expect(tx.loyaltyReward.updateMany).toHaveBeenCalledWith({
      where: expect.objectContaining({
        orderId: 'order-a',
        status: { in: ['RESERVED', 'REDEEMED'] },
      }),
      data: expect.objectContaining({ status: 'AVAILABLE', orderId: null }),
    });
  });

  it('dá 7 dias ao prêmio que venceu durante o pedido, menos no Pix online nunca pago', async () => {
    const tx = transaction();
    await restoreLoyaltyRewardForCancelledOrder(tx as never, {
      tenantId: 'tenant-a',
      storeId: 'store-a',
      orderId: 'order-a',
    });
    const calls = tx.loyaltyReward.updateMany.mock.calls.map(([call]) => call);
    const [unpaid, extended] = calls;
    expect(unpaid).toMatchObject({
      where: { order: { payment: { is: { provider: { not: null }, paidAt: null } } } },
      data: { status: 'EXPIRED' },
    });
    expect(extended.data.status).toBe('AVAILABLE');
    // Só venceu o que é de antes de hoje, no horário da loja.
    expect(extended.where.expiresAt).toEqual({ lt: new Date('2026-08-28T03:00:00.000Z') });
    expect(extended.data.expiresAt).toEqual(new Date('2026-09-04T12:00:00.000Z'));
  });

  it('processa safe claim somente para pedidos entregues ainda sem contribuição', async () => {
    const tx = transaction();
    tx.order.findMany.mockResolvedValueOnce([{ id: 'order-a' }]);
    await processClaimedDeliveredOrders(tx as never, {
      tenantId: 'tenant-a',
      storeId: 'store-a',
      customerId: 'customer-a',
    });
    expect(tx.order.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          tenantId: 'tenant-a',
          storeId: 'store-a',
          customerId: 'customer-a',
          status: 'DELIVERED',
          loyaltyContribution: null,
        },
      }),
    );
    expect(tx.loyaltyContribution.create).toHaveBeenCalledOnce();
  });

  it('torna a restauração repetida um no-op seguro', async () => {
    const tx = transaction();
    tx.loyaltyReward.updateMany.mockResolvedValue({ count: 0 });
    await expect(
      restoreLoyaltyRewardForCancelledOrder(tx as never, {
        tenantId: 'tenant-a',
        storeId: 'store-a',
        orderId: 'order-a',
      }),
    ).resolves.toBe(0);
  });

  it('gera o lembrete de expiração uma vez por benefício via outbox', async () => {
    const tx = transaction();
    tx.loyaltyReward.findMany.mockResolvedValueOnce([
      {
        id: 'reward-a',
        tenantId: 'tenant-a',
        storeId: 'store-a',
        consumerIdentityId: 'identity-a',
        expiresAt: new Date('2026-08-31T12:00:00.000Z'),
        consumerIdentity: { communicationPreferences: [] },
      },
    ]);
    tx.operationalOutboxEvent.createMany.mockResolvedValueOnce({ count: 1 });

    const result = await queueExpiringLoyaltyNotifications(tx as never);

    expect(result.queued).toBe(1);
    expect(tx.operationalOutboxEvent.createMany).toHaveBeenCalledWith(
      expect.objectContaining({
        skipDuplicates: true,
        data: [
          expect.objectContaining({
            aggregateId: 'reward-a',
            eventType: 'LOYALTY_REWARD_EXPIRING',
          }),
        ],
      }),
    );
  });

  it('não cria avisos de benefício quando a pessoa os desativou', async () => {
    const tx = transaction();
    tx.consumerCommunicationPreference.findUnique.mockResolvedValueOnce({
      benefitEarnedEnabled: false,
      benefitExpiringEnabled: true,
    });

    await processLoyaltyForOrder(tx as never, {
      tenantId: 'tenant-a',
      storeId: 'store-a',
      orderId: 'order-a',
    });

    expect(tx.operationalOutboxEvent.create).not.toHaveBeenCalled();
    expect(tx.loyaltyReward.create).toHaveBeenCalledOnce();
  });

  it('não enfileira lembrete perto de vencer quando a preferência está desativada na Store', async () => {
    const tx = transaction();
    tx.loyaltyReward.findMany.mockResolvedValueOnce([
      {
        id: 'reward-a',
        tenantId: 'tenant-a',
        storeId: 'store-a',
        consumerIdentityId: 'identity-a',
        expiresAt: new Date('2026-08-31T12:00:00.000Z'),
        consumerIdentity: {
          communicationPreferences: [{ storeId: 'store-a', benefitExpiringEnabled: false }],
        },
      },
    ]);

    await expect(queueExpiringLoyaltyNotifications(tx as never)).resolves.toMatchObject({
      queued: 0,
    });
    expect(tx.operationalOutboxEvent.createMany).not.toHaveBeenCalled();
  });
});
