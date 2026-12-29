// @vitest-environment node
import { randomUUID } from 'node:crypto';

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { getStoreDayRangeUtc, getStoreLocalDate } from '@/lib/time/store-time';

import { resolveTestDatabaseUrl } from '../support/local-database';

// Reembolso tira o ponto da Fidelidade, contra um Postgres de verdade.
// Só roda com TEAM_TEST_DATABASE_URL local.
const databaseUrl = resolveTestDatabaseUrl(process.env.TEAM_TEST_DATABASE_URL);

const requireContext = vi.hoisted(() => vi.fn());
vi.mock('@/server/services/store-context.service', () => ({
  requireActiveStoreContext: requireContext,
}));
vi.mock('@/server/database/client', async () => {
  const { PrismaPg } = await import('@prisma/adapter-pg');
  const { PrismaClient } = await import('@prisma/client');
  let client: InstanceType<typeof PrismaClient> | undefined;
  return {
    getDb: () =>
      (client ??= new PrismaClient({
        adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL, max: 4 }),
      })),
  };
});

describe.skipIf(!databaseUrl)('reembolso na Fidelidade', { timeout: 30_000 }, async () => {
  vi.stubEnv('DATABASE_URL', databaseUrl ?? '');
  if (!databaseUrl) return;

  const { getDb } = await import('@/server/database/client');
  const {
    getCheckoutLoyaltyRewards,
    getConsumerLoyaltyState,
    getOutstandingLoyaltyRewardsSummary,
    processLoyaltyForOrder,
    queueExpiringLoyaltyNotifications,
    restoreLoyaltyRewardForCancelledOrder,
  } = await import('@/server/services/loyalty.service');
  const { mergeCustomers } = await import('@/server/services/customers-v1.service');
  const db = getDb();
  let tenantId: string;
  let storeId: string;
  let identityId: string;
  let customerId: string;

  beforeAll(async () => {
    tenantId = (await db.tenant.create({ data: { name: 'Loja', status: 'ACTIVE' } })).id;
    storeId = (
      await db.store.create({
        data: { tenantId, name: 'Loja', slug: `s-${randomUUID()}`, status: 'OPEN' },
      })
    ).id;
    await db.storeEntitlement.create({
      data: { tenantId, storeId, loyaltyEnabled: true, consumerIdentityEnabled: true },
    });
    await db.loyaltyProgram.create({
      data: {
        tenantId,
        storeId,
        version: 1,
        isActive: true,
        requiredOrders: 3,
        rewardType: 'FIXED_DISCOUNT',
        rewardValue: 1_000,
        minimumOrderValue: 0,
        validityDays: 30,
        createdAt: new Date(Date.now() - 60_000),
      },
    });
  });

  beforeEach(async () => {
    const phone = `55799${Math.floor(1e7 + Math.random() * 9e7)}`;
    identityId = (
      await db.consumerIdentity.create({
        data: { phoneNormalized: phone, phoneVerifiedAt: new Date() },
      })
    ).id;
    customerId = (
      await db.customer.create({
        data: {
          tenantId,
          name: 'Ana',
          phone,
          phoneNormalized: phone,
          consumerIdentityId: identityId,
          consumerIdentityLinkedAt: new Date(),
          consumerIdentityLinkProof: 'ORDER_PUBLIC_TOKEN',
        },
      })
    ).id;
  });

  const project = (orderId: string) =>
    db.$transaction((tx) => processLoyaltyForOrder(tx, { tenantId, storeId, orderId }));

  const createOrder = (
    status: 'PAID' | 'REFUNDED' | 'PENDING',
    subtotal = 3_000,
    createdAt = new Date(),
    data: { storeId?: string; customerId?: string; status?: 'CONFIRMED' } = {},
  ) =>
    db.order.create({
      data: {
        tenantId,
        storeId,
        customerId,
        customerName: 'Ana',
        customerPhone: '79999999999',
        status: 'DELIVERED',
        paymentStatus: status,
        paymentMethod: 'CASH',
        modality: 'PICKUP',
        subtotal,
        total: subtotal,
        idempotencyKey: randomUUID(),
        createdAt,
        deliveredAt: data.status ? null : new Date(),
        ...data,
        payment: {
          create: {
            method: 'CASH',
            status,
            amount: subtotal,
            paidAt: status === 'PENDING' ? null : new Date(),
            ...refundOf(status),
          },
        },
      },
    });

  const refundOf = (status: 'PAID' | 'REFUNDED' | 'PENDING') =>
    status === 'REFUNDED'
      ? {
          refundedAt: new Date(),
          refundAmount: 3_000,
          refundMethod: 'CASH' as const,
          refundReasonCode: 'CUSTOMER_REQUEST',
        }
      : {};

  async function buy(times = 1) {
    const ids: string[] = [];
    for (let index = 0; index < times; index += 1) {
      const order = await createOrder('PAID');
      await project(order.id);
      ids.push(order.id);
    }
    return ids;
  }

  async function refund(orderId: string) {
    await db.order.update({
      where: { id: orderId },
      data: {
        paymentStatus: 'REFUNDED',
        payment: { update: { status: 'REFUNDED', ...refundOf('REFUNDED') } },
      },
    });
    return project(orderId);
  }

  async function card() {
    const where = { storeId, consumerIdentityId: identityId };
    const active = await db.loyaltyCycle.findFirst({ where: { ...where, status: 'ACTIVE' } });
    const rewards = await db.loyaltyReward.findMany({ where, orderBy: { createdAt: 'asc' } });
    return { progress: active?.progress ?? 0, rewards: rewards.map((reward) => reward.status) };
  }

  const startOfToday = (timeZone = 'America/Fortaleza') =>
    getStoreDayRangeUtc(getStoreLocalDate(new Date(), timeZone), timeZone).start;
  // Último instante de ontem no horário da loja: o prêmio já venceu.
  const yesterday = () => new Date(startOfToday().getTime() - 1);

  const redeem = () =>
    db.loyaltyReward.updateMany({
      where: { consumerIdentityId: identityId, status: 'AVAILABLE' },
      data: { status: 'REDEEMED', redeemedAt: new Date() },
    });

  it('cartela aberta perde um ponto, uma vez só', async () => {
    const [first] = await buy(2);
    await refund(first);
    await project(first);
    expect(await card()).toEqual({ progress: 1, rewards: [] });
    // O ponto original continua guardado.
    expect(await db.loyaltyContribution.count({ where: { consumerIdentityId: identityId } })).toBe(
      2,
    );
  });

  it('prêmio não usado fica e o ponto sai da cartela seguinte', async () => {
    const [first] = await buy(4);
    await refund(first);
    expect(await card()).toEqual({ progress: 0, rewards: ['AVAILABLE'] });
  });

  it('sem cartela seguinte, suspende o prêmio e o próximo pedido o devolve', async () => {
    const orders = await buy(3);
    await refund(orders[1]);
    expect(await card()).toEqual({ progress: 2, rewards: ['CANCELLED'] });
    await buy(1);
    expect(await card()).toEqual({ progress: 0, rewards: ['CANCELLED', 'AVAILABLE'] });
  });

  it('avisa o cliente só enquanto o prêmio está em espera', async () => {
    const onHold = async () =>
      (await getConsumerLoyaltyState({ tenantId, storeId, consumerIdentityId: identityId }))
        ?.rewardOnHold;
    const orders = await buy(2);
    await refund(orders[0]);
    expect(await onHold()).toBe(false); // Perdeu só um ponto; não havia prêmio.
    await buy(2);
    expect(await onHold()).toBe(false);
    await refund(orders[1]);
    expect(await onHold()).toBe(true);
    await buy(1);
    expect(await onHold()).toBe(false); // Reconquistou o prêmio.
    await buy(1);
    expect(await onHold()).toBe(false);
  });

  it('suspende também quando a cartela seguinte já voltou a zero', async () => {
    const orders = await buy(4);
    await refund(orders[0]);
    await refund(orders[3]);
    expect(await card()).toEqual({ progress: 2, rewards: ['CANCELLED'] });
  });

  it('reembolsar todos os pedidos zera tudo, sem saldo negativo', async () => {
    for (const orderId of await buy(4)) await refund(orderId);
    expect(await card()).toEqual({ progress: 0, rewards: ['CANCELLED'] });
  });

  it('segue o saldo depois que o prêmio suspenso foi reconquistado', async () => {
    const orders = await buy(3);
    await refund(orders[0]);
    await buy(1);
    await refund(orders[1]);
    expect(await card()).toEqual({ progress: 2, rewards: ['CANCELLED', 'CANCELLED'] });
  });

  it('não cobra nada quando o prêmio já foi usado', async () => {
    const [first] = await buy(3);
    await redeem();
    await buy(1);
    await refund(first);
    expect(await card()).toEqual({ progress: 1, rewards: ['REDEEMED'] });
    expect(
      await db.loyaltyContributionReversal.findFirst({
        where: { contribution: { orderId: first } },
        select: { outcome: true },
      }),
    ).toEqual({ outcome: 'KEPT' });
  });

  it('prêmio vencido não muda nada', async () => {
    const [first] = await buy(3);
    await db.loyaltyReward.updateMany({
      where: { consumerIdentityId: identityId },
      data: { expiresAt: yesterday() },
    });
    await refund(first);
    expect((await card()).progress).toBe(0);
    expect((await card()).rewards).not.toContain('CANCELLED');
  });

  it('pedido reembolsado antes de pontuar não gera ponto nem estorno', async () => {
    await buy(1);
    const late = await createOrder('REFUNDED');
    await project(late.id);
    expect(await card()).toEqual({ progress: 1, rewards: [] });
  });

  async function buyWithReward() {
    const [orderId] = await buy(1);
    await db.loyaltyReward.updateMany({
      where: { consumerIdentityId: identityId, status: 'AVAILABLE' },
      data: { status: 'REDEEMED', redeemedAt: new Date(), orderId },
    });
    return orderId;
  }

  it('reembolso do pedido pago com prêmio devolve o prêmio e tira o ponto dele', async () => {
    await buy(3);
    const orderId = await buyWithReward();
    expect(await card()).toEqual({ progress: 1, rewards: ['REDEEMED'] });
    await refund(orderId);
    expect(await card()).toEqual({ progress: 0, rewards: ['AVAILABLE'] });
  });

  it('aviso repetido não devolve de novo um prêmio já usado em outro pedido', async () => {
    await buy(3);
    const first = await buyWithReward();
    await refund(first);
    await buyWithReward();
    await project(first);
    expect(await card()).toEqual({ progress: 1, rewards: ['REDEEMED'] });
  });

  it('devolve o prêmio mesmo quando o pedido ainda não tinha pontuado', async () => {
    await buy(3);
    const late = await createOrder('REFUNDED');
    await db.loyaltyReward.updateMany({
      where: { consumerIdentityId: identityId },
      data: { status: 'REDEEMED', redeemedAt: new Date(), orderId: late.id },
    });
    await project(late.id);
    expect(await card()).toEqual({ progress: 0, rewards: ['AVAILABLE'] });
  });

  describe('juntar duas fichas', () => {
    let otherId: string;

    beforeEach(async () => {
      const user = await db.user.create({
        data: { name: 'Dono', email: `${randomUUID()}@ex.com`, authUserId: randomUUID() },
      });
      requireContext.mockResolvedValue({
        session: { tenantId, userId: user.id, tenantRole: 'OWNER' },
        store: {
          id: storeId,
          entitlement: { consumerIdentityEnabled: true },
        },
      });
      const phone = `55798${Math.floor(1e7 + Math.random() * 9e7)}`;
      otherId = (
        await db.customer.create({ data: { tenantId, name: 'Ana', phone, phoneNormalized: phone } })
      ).id;
    });

    const orderOf = (
      id: string,
      status: 'PAID' | 'REFUNDED' | 'PENDING' = 'PAID',
      data: { storeId?: string; status?: 'CONFIRMED' } = {},
    ) => createOrder(status, 3_000, new Date(), { customerId: id, ...data });

    it('conta os pedidos da outra ficha e pode completar a cartela', async () => {
      await buy(1);
      await orderOf(otherId);
      await orderOf(otherId);
      await mergeCustomers(customerId, otherId);
      expect(await card()).toEqual({ progress: 0, rewards: ['AVAILABLE'] });
    });

    it('conta também quando a conta estava na ficha que foi apagada', async () => {
      await buy(1);
      await orderOf(otherId);
      await mergeCustomers(otherId, customerId);
      expect(await card()).toEqual({ progress: 2, rewards: [] });
    });

    it('não conta pedido em aberto, não pago ou reembolsado', async () => {
      await buy(1);
      await orderOf(otherId, 'PENDING', { status: 'CONFIRMED' });
      await orderOf(otherId, 'PENDING');
      await orderOf(otherId, 'REFUNDED');
      await mergeCustomers(customerId, otherId);
      expect(await card()).toEqual({ progress: 1, rewards: [] });
    });

    it('não conta duas vezes se o aviso do pedido chegar de novo', async () => {
      await buy(1);
      const { id } = await orderOf(otherId);
      await mergeCustomers(customerId, otherId);
      await project(id);
      expect(await card()).toEqual({ progress: 2, rewards: [] });
    });

    it('cada loja conta na própria cartela', async () => {
      const second = await db.store.create({
        data: { tenantId, name: 'Filial', slug: `s-${randomUUID()}`, status: 'OPEN' },
      });
      await db.storeEntitlement.create({
        data: {
          tenantId,
          storeId: second.id,
          loyaltyEnabled: true,
          consumerIdentityEnabled: true,
        },
      });
      await db.loyaltyProgram.create({
        data: {
          tenantId,
          storeId: second.id,
          version: 1,
          isActive: true,
          requiredOrders: 5,
          rewardValue: 1_000,
          createdAt: new Date(Date.now() - 60_000),
        },
      });
      await buy(1);
      await orderOf(otherId);
      await orderOf(otherId, 'PAID', { storeId: second.id });
      await mergeCustomers(customerId, otherId);
      expect((await card()).progress).toBe(2);
      expect(
        await db.loyaltyCycle.findFirst({
          where: { storeId: second.id, consumerIdentityId: identityId },
          select: { progress: true },
        }),
      ).toEqual({ progress: 1 });
    });

    it('sem conta em nenhuma ficha, junta e não cria ponto', async () => {
      const phone = `55797${Math.floor(1e7 + Math.random() * 9e7)}`;
      const third = await db.customer.create({
        data: { tenantId, name: 'Ana', phone, phoneNormalized: phone },
      });
      const kept = await orderOf(third.id);
      const moved = await orderOf(otherId);
      await mergeCustomers(third.id, otherId);
      expect(await db.order.count({ where: { customerId: third.id } })).toBe(2);
      expect(
        await db.loyaltyContribution.count({ where: { orderId: { in: [kept.id, moved.id] } } }),
      ).toBe(0);
    });
  });

  describe('pedido feito com a Fidelidade desligada', () => {
    const hoursAgo = (hours: number) => new Date(Date.now() - hours * 60 * 60 * 1_000);
    const shared = { tenantId: '', storeId: '' };

    // Ligada de 6h a 4h atrás, pausada até 2h atrás e religada com outra regra.
    beforeAll(async () => {
      Object.assign(shared, { tenantId, storeId });
      storeId = (
        await db.store.create({
          data: { tenantId, name: 'Loja 2', slug: `s-${randomUUID()}`, status: 'OPEN' },
        })
      ).id;
      await db.storeEntitlement.create({
        data: { tenantId, storeId, loyaltyEnabled: true, consumerIdentityEnabled: true },
      });
      const version = (data: {
        version: number;
        isActive: boolean;
        createdAt: Date;
        updatedAt: Date;
      }) =>
        db.loyaltyProgram.create({
          data: {
            tenantId,
            storeId,
            requiredOrders: 5,
            rewardType: 'FIXED_DISCOUNT',
            rewardValue: 1_000,
            minimumOrderValue: 0,
            ...data,
          },
        });
      await version({
        version: 1,
        isActive: false,
        createdAt: hoursAgo(6),
        updatedAt: hoursAgo(4),
      });
      await version({
        version: 2,
        isActive: false,
        createdAt: hoursAgo(4),
        updatedAt: hoursAgo(4),
      });
      await version({
        version: 3,
        isActive: true,
        createdAt: hoursAgo(2),
        updatedAt: hoursAgo(2),
      });
    });
    afterAll(() => {
      ({ tenantId, storeId } = shared);
    });

    it.each([
      ['antes de ligar', 7, 0],
      ['com a regra anterior ligada', 5, 1],
      ['durante a pausa', 3, 0],
      ['com a regra atual ligada', 1, 1],
    ])('%s e concluído agora', async (_label, hours, progress) => {
      const order = await createOrder('PAID', 3_000, hoursAgo(hours));
      await project(order.id);
      expect(await card()).toEqual({ progress, rewards: [] });
    });
  });

  describe('prêmio vale até o fim do último dia, no horário da loja', () => {
    const scope = () => ({ tenantId, storeId, consumerIdentityId: identityId });
    const expireAt = (expiresAt: Date) =>
      db.loyaltyReward.updateMany({
        where: { consumerIdentityId: identityId },
        data: { expiresAt },
      });
    const status = async () =>
      (await db.loyaltyReward.findFirstOrThrow({ where: { consumerIdentityId: identityId } }))
        .status;

    it('ainda vale depois da hora em que foi ganho', async () => {
      await buy(3);
      await expireAt(startOfToday());
      expect((await getConsumerLoyaltyState(scope()))?.rewards).toHaveLength(1);
      const [offered] = await db.$transaction((tx) => getCheckoutLoyaltyRewards(tx, scope()));
      // A sacola compara com a hora atual: recebe o fim do dia, na mesma data.
      expect(offered?.expiresAt?.getTime()).toBe(
        getStoreDayRangeUtc(
          getStoreLocalDate(new Date(), 'America/Fortaleza'),
          'America/Fortaleza',
        ).end.getTime() - 1,
      );
      await queueExpiringLoyaltyNotifications(db);
      expect(await status()).toBe('AVAILABLE');
    });

    it('vence na virada do dia', async () => {
      await buy(3);
      await expireAt(yesterday());
      expect(await db.$transaction((tx) => getCheckoutLoyaltyRewards(tx, scope()))).toEqual([]);
      expect(await status()).toBe('EXPIRED');
    });

    it('conta como prêmio em aberto quando a Fidelidade sai do plano', async () => {
      const before = (await getOutstandingLoyaltyRewardsSummary(tenantId, storeId)).count;
      await buy(3);
      await expireAt(startOfToday());
      expect((await getOutstandingLoyaltyRewardsSummary(tenantId, storeId)).count).toBe(before + 1);
    });

    it('reembolso ainda suspende o prêmio no último dia', async () => {
      const [first] = await buy(3);
      await expireAt(startOfToday());
      await refund(first);
      expect(await card()).toEqual({ progress: 2, rewards: ['CANCELLED'] });
    });

    it('cancelar no último dia devolve o prêmio com a mesma data', async () => {
      await buy(3);
      const orderId = await buyWithReward();
      const expiresAt = startOfToday();
      await expireAt(expiresAt);
      await db.$transaction((tx) =>
        restoreLoyaltyRewardForCancelledOrder(tx, { tenantId, storeId, orderId }),
      );
      expect(
        await db.loyaltyReward.findFirstOrThrow({ where: { consumerIdentityId: identityId } }),
      ).toMatchObject({ status: 'AVAILABLE', expiresAt });
    });

    it('a rotina geral respeita o fuso de cada loja', async () => {
      await buy(3);
      const zones = ['America/Fortaleza', 'Pacific/Kiritimati'];
      const starts = zones.map((zone) => startOfToday(zone).getTime());
      // Ainda é "hoje" em um fuso e já é "ontem" no outro.
      await expireAt(new Date(Math.max(...starts) - 1));
      const [earlier, later] =
        starts[0]! < starts[1]! ? [zones[0]!, zones[1]!] : [zones[1]!, zones[0]!];
      try {
        await db.store.update({ where: { id: storeId }, data: { timeZone: earlier } });
        await queueExpiringLoyaltyNotifications(db);
        expect(await status()).toBe('AVAILABLE');
        await db.store.update({ where: { id: storeId }, data: { timeZone: later } });
        await queueExpiringLoyaltyNotifications(db);
        expect(await status()).toBe('EXPIRED');
      } finally {
        await db.store.update({ where: { id: storeId }, data: { timeZone: zones[0]! } });
      }
    });
  });

  describe('prêmio que venceu durante o pedido', () => {
    const DAY = 24 * 60 * 60 * 1_000;
    const reward = () =>
      db.loyaltyReward.findFirstOrThrow({ where: { consumerIdentityId: identityId } });
    const expireNow = () =>
      db.loyaltyReward.updateMany({
        where: { consumerIdentityId: identityId },
        data: { expiresAt: yesterday() },
      });
    const cancel = (orderId: string) =>
      db.$transaction((tx) =>
        restoreLoyaltyRewardForCancelledOrder(tx, { tenantId, storeId, orderId }),
      );

    function expectSevenDays(expiresAt: Date | null) {
      const days = ((expiresAt?.getTime() ?? 0) - Date.now()) / DAY;
      expect(days).toBeGreaterThan(6.99);
      expect(days).toBeLessThanOrEqual(7.01);
    }

    it('volta com 7 dias quando a loja reembolsa', async () => {
      await buy(3);
      const orderId = await buyWithReward();
      await expireNow();
      await refund(orderId);
      expect(await card()).toEqual({ progress: 0, rewards: ['AVAILABLE'] });
      expectSevenDays((await reward()).expiresAt);
    });

    it('volta com 7 dias quando a loja cancela, uma vez só', async () => {
      await buy(3);
      const orderId = await buyWithReward();
      await expireNow();
      await cancel(orderId);
      const { expiresAt } = await reward();
      expectSevenDays(expiresAt);
      await cancel(orderId);
      expect((await reward()).expiresAt).toEqual(expiresAt);
    });

    it('não muda o prazo de um prêmio que ainda vale', async () => {
      await buy(3);
      const { expiresAt } = await reward();
      await cancel(await buyWithReward());
      expect(await reward()).toMatchObject({ status: 'AVAILABLE', expiresAt });
    });

    it('continua vencido quando o Pix online nunca foi pago', async () => {
      await buy(3);
      const order = await db.order.create({
        data: {
          tenantId,
          storeId,
          customerId,
          customerName: 'Ana',
          customerPhone: '79999999999',
          status: 'CANCELLED',
          cancelledAt: new Date(),
          paymentStatus: 'CANCELLED',
          paymentMethod: 'PIX',
          modality: 'PICKUP',
          subtotal: 3_000,
          total: 3_000,
          idempotencyKey: randomUUID(),
          payment: {
            create: {
              method: 'PIX',
              provider: 'MERCADO_PAGO',
              status: 'CANCELLED',
              amount: 3_000,
              cancelledAt: new Date(),
            },
          },
        },
      });
      await db.loyaltyReward.updateMany({
        where: { consumerIdentityId: identityId },
        data: { status: 'REDEEMED', redeemedAt: new Date(), orderId: order.id },
      });
      await expireNow();
      await cancel(order.id);
      expect(await reward()).toMatchObject({ status: 'EXPIRED', orderId: null });
    });
  });

  describe('valor mínimo para ganhar ponto', () => {
    const minimum = (value: number) =>
      db.loyaltyProgram.updateMany({ where: { storeId }, data: { minimumEarningValue: value } });
    const order = async (subtotal: number) => {
      const { id } = await createOrder('PAID', subtotal);
      return project(id);
    };
    afterEach(() => minimum(0));

    it('conta a partir do valor exato e não abre cartela para pedido menor', async () => {
      await minimum(2_000);
      expect(await order(1_999)).toMatchObject({ credited: false, reason: 'below_minimum' });
      const where = { consumerIdentityId: identityId };
      expect(await db.loyaltyCycle.count({ where })).toBe(0);
      expect(await order(2_000)).toMatchObject({ credited: true, progress: 1 });
      expect(await order(1_999)).toMatchObject({ credited: false });
      expect((await card()).progress).toBe(1);
    });

    it('quem já tem cartela aberta continua com a regra anterior', async () => {
      await order(500);
      await minimum(2_000);
      await order(500);
      expect(await order(500)).toMatchObject({ rewardCreated: true });
      // A próxima cartela já nasce com a regra nova.
      expect(await order(500)).toMatchObject({ credited: false, reason: 'below_minimum' });
      expect((await card()).rewards).toEqual(['AVAILABLE']);
    });

    it('o saldo devolvido por reembolso mantém o mínimo da cartela original', async () => {
      await minimum(2_000);
      const ids = await buy(3);
      await minimum(0);
      await refund(ids[2]);
      expect(await order(500)).toMatchObject({ credited: false, reason: 'below_minimum' });
      expect(await order(2_000)).toMatchObject({ rewardCreated: true });
    });
  });

  it('o banco recusa alterar o estorno', async () => {
    const [first] = await buy(1);
    await refund(first);
    await expect(
      db.loyaltyContributionReversal.updateMany({
        where: { contribution: { orderId: first } },
        data: { outcome: 'KEPT' },
      }),
    ).rejects.toThrow();
  });
});
