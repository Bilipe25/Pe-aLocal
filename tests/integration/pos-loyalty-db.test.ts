// @vitest-environment node
import { randomUUID } from 'node:crypto';

import type { TenantRole } from '@prisma/client';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { PosOrderInput } from '@/schemas/pos';

import { resolveTestDatabaseUrl } from '../support/local-database';

// Prêmio usado no balcão, pelos mesmos serviços do PDV, contra um Postgres de verdade.
// Só roda com TEAM_TEST_DATABASE_URL local.
const databaseUrl = resolveTestDatabaseUrl(process.env.TEAM_TEST_DATABASE_URL);

const requireContext = vi.hoisted(() => vi.fn());
vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
  updateTag: vi.fn(),
  unstable_cache: (load: unknown) => load,
}));
vi.mock('@/lib/pusher/server', () => ({}));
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

describe.skipIf(!databaseUrl)('prêmio no balcão', { timeout: 30_000 }, async () => {
  vi.stubEnv('DATABASE_URL', databaseUrl ?? '');
  if (!databaseUrl) return;

  const { getDb } = await import('@/server/database/client');
  const { calculatePosQuote, createPosOrder } = await import('@/server/services/pos-order.service');
  const { findPosLoyaltyCustomer } = await import('@/server/services/pos-loyalty.service');
  const { processLoyaltyForOrder, restoreLoyaltyRewardForCancelledOrder } =
    await import('@/server/services/loyalty.service');
  const db = getDb();

  let scope: { tenantId: string; storeId: string };
  let userId: string;
  let productId: string;
  let programId: string;
  let ana: { customerId: string; identityId: string; phone: string };
  let rewardId: string;

  async function createStore() {
    const { id: tenantId } = await db.tenant.create({ data: { name: 'Loja', status: 'ACTIVE' } });
    const { id: storeId } = await db.store.create({
      data: {
        tenantId,
        name: 'Loja',
        slug: `s-${randomUUID()}`,
        status: 'OPEN',
        address: {
          create: {
            street: 'Rua A',
            number: '1',
            neighborhood: 'Centro',
            city: 'Aracaju',
            state: 'SE',
            zipCode: '49000000',
          },
        },
        openingHours: {
          create: (
            ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'] as const
          ).map((dayOfWeek) => ({ dayOfWeek, openTime: '00:00', closeTime: '23:59' })),
        },
        settings: {
          create: {
            acceptsPix: true,
            pixKeyType: 'EMAIL',
            pixKey: 'loja@exemplo.com',
            pixRecipient: 'Loja',
            acceptsCash: true,
          },
        },
      },
    });
    const entitlement = { posEnabled: true, loyaltyEnabled: true, consumerIdentityEnabled: true };
    await db.storeEntitlement.upsert({
      where: { storeId },
      create: { tenantId, storeId, ...entitlement },
      update: entitlement,
    });
    return { tenantId, storeId };
  }

  const as = async (tenantRole: TenantRole) => {
    const store = await db.store.findUniqueOrThrow({
      where: { id: scope.storeId },
      include: { entitlement: true },
    });
    requireContext.mockResolvedValue({
      session: {
        userId,
        name: 'Equipe',
        tenantId: scope.tenantId,
        tenantRole,
        permissionOverrides: {},
      },
      store,
    });
  };

  async function createCustomer() {
    const phone = `55799${Math.floor(1e7 + Math.random() * 9e7)}`;
    const identity = await db.consumerIdentity.create({
      data: { phoneNormalized: phone, phoneVerifiedAt: new Date() },
    });
    const customer = await db.customer.create({
      data: {
        tenantId: scope.tenantId,
        name: 'Ana Ribeiro',
        phone,
        phoneNormalized: phone,
        consumerIdentityId: identity.id,
        consumerIdentityLinkedAt: new Date(),
        consumerIdentityLinkProof: 'ORDER_PUBLIC_TOKEN',
      },
    });
    await db.order.create({
      data: {
        ...scope,
        customerId: customer.id,
        customerName: 'Ana Ribeiro',
        customerPhone: phone,
        status: 'DELIVERED',
        paymentStatus: 'PAID',
        paymentMethod: 'CASH',
        modality: 'PICKUP',
        subtotal: 3_000,
        total: 3_000,
        idempotencyKey: randomUUID(),
        deliveredAt: new Date(),
        payment: { create: { method: 'CASH', status: 'PAID', amount: 3_000, paidAt: new Date() } },
      },
    });
    return { customerId: customer.id, identityId: identity.id, phone };
  }

  const createReward = async (identityId: string, minimumOrderValue = 0) => {
    const rule = {
      ...scope,
      consumerIdentityId: identityId,
      rewardType: 'FIXED_DISCOUNT' as const,
      minimumOrderValue,
    };
    const cycle = await db.loyaltyCycle.create({
      data: {
        ...rule,
        rewardValue: 1_000,
        programId,
        programVersion: 1,
        requiredOrders: 5,
        progress: 5,
        status: 'COMPLETED',
        completedAt: new Date(),
      },
    });
    return (await db.loyaltyReward.create({ data: { ...rule, value: 1_000, cycleId: cycle.id } }))
      .id;
  };

  const intent = (extra: Partial<PosOrderInput> = {}) => ({
    modality: 'PICKUP' as const,
    customerId: ana.customerId,
    customerName: 'Ana Ribeiro',
    customerPhone: ana.phone,
    items: [
      {
        kind: 'PRODUCT' as const,
        lineId: '20000000-0000-4000-8000-000000000001',
        productId,
        quantity: 1,
        notes: '',
        optionIds: [],
      },
    ],
    notes: '',
    ...extra,
  });
  const quote = async (extra: Partial<PosOrderInput> = {}) =>
    (await calculatePosQuote(intent(extra))).quote;
  const order = async (
    extra: Partial<PosOrderInput> = {},
    fingerprint?: string,
    idempotencyKey: string = randomUUID(),
  ) =>
    createPosOrder({
      ...intent(extra),
      paymentMethod: 'CASH',
      paidNow: false,
      saveCustomerData: false,
      expectedQuoteFingerprint: fingerprint ?? (await quote(extra)).quoteFingerprint,
      idempotencyKey,
    });
  const reward = () => db.loyaltyReward.findUniqueOrThrow({ where: { id: rewardId } });
  const setOption = (counterRedemptionEnabled: boolean) =>
    db.loyaltyProgram.update({ where: { id: programId }, data: { counterRedemptionEnabled } });

  beforeAll(() => {
    for (const method of ['error', 'info', 'warn'] as const) {
      vi.spyOn(console, method).mockImplementation(() => {});
    }
  });

  beforeEach(async () => {
    scope = await createStore();
    userId = (
      await db.user.create({ data: { name: 'Equipe', email: `${randomUUID()}@exemplo.com` } })
    ).id;
    const category = await db.category.create({ data: { ...scope, name: 'Lanches' } });
    productId = (
      await db.product.create({
        data: { ...scope, categoryId: category.id, name: 'X-Bacon', basePrice: 3_000 },
      })
    ).id;
    programId = (
      await db.loyaltyProgram.create({
        data: {
          ...scope,
          version: 1,
          isActive: true,
          requiredOrders: 5,
          rewardType: 'FIXED_DISCOUNT',
          rewardValue: 1_000,
          counterRedemptionEnabled: true,
          createdAt: new Date(Date.now() - 60_000),
        },
      })
    ).id;
    ana = await createCustomer();
    rewardId = await createReward(ana.identityId);
    await as('ATTENDANT');
  });

  it('acha o cliente pelo telefone completo e mostra o prêmio', async () => {
    expect(await findPosLoyaltyCustomer(ana.phone)).toEqual({
      customerId: ana.customerId,
      name: 'Ana Ribeiro',
      rewards: [{ id: rewardId, title: 'R$ 10,00 de desconto', validUntil: null }],
    });
    expect(await findPosLoyaltyCustomer(ana.phone.slice(0, 9))).toBeNull();
    expect(await findPosLoyaltyCustomer('5579988887777')).toBeNull();
  });

  it('desconta no servidor, marca o prêmio como usado e guarda quem atendeu', async () => {
    expect(await quote()).toMatchObject({
      total: 3_000,
      recommendedLoyaltyRewardId: rewardId,
      appliedLoyaltyRewardId: null,
    });
    const created = await order({ loyaltyRewardId: rewardId });
    expect(await db.order.findUniqueOrThrow({ where: { id: created.id } })).toMatchObject({
      customerId: ana.customerId,
      subtotal: 3_000,
      discount: 1_000,
      total: 2_000,
      createdById: userId,
    });
    expect(await reward()).toMatchObject({ status: 'REDEEMED', orderId: created.id });
    expect(await quote({ loyaltyRewardId: rewardId })).toMatchObject({
      total: 3_000,
      appliedLoyaltyRewardId: null,
    });
  });

  it('repetir o envio devolve o mesmo pedido, sem gastar nada de novo', async () => {
    const { quoteFingerprint } = await quote({ loyaltyRewardId: rewardId });
    const key = randomUUID();
    const first = await order({ loyaltyRewardId: rewardId }, quoteFingerprint, key);
    const second = await order({ loyaltyRewardId: rewardId }, quoteFingerprint, key);
    expect(second.id).toBe(first.id);
    expect(second.created).toBe(false);
  });

  it('o mesmo prêmio não entra em dois pedidos', async () => {
    const { quoteFingerprint } = await quote({ loyaltyRewardId: rewardId });
    await order({ loyaltyRewardId: rewardId }, quoteFingerprint);
    await expect(order({ loyaltyRewardId: rewardId }, quoteFingerprint)).rejects.toThrow(
      'não está mais disponível',
    );
    expect(await db.order.count({ where: { ...scope, status: { not: 'DELIVERED' } } })).toBe(1);
  });

  it('cancelar o pedido devolve o prêmio, que pode ser usado de novo', async () => {
    const { id: orderId } = await order({ loyaltyRewardId: rewardId });
    await db.order.update({
      where: { id: orderId },
      data: {
        status: 'CANCELLED',
        paymentStatus: 'CANCELLED',
        cancelledAt: new Date(),
        payment: { update: { status: 'CANCELLED', cancelledAt: new Date() } },
      },
    });
    await db.$transaction((tx) => restoreLoyaltyRewardForCancelledOrder(tx, { ...scope, orderId }));
    expect(await reward()).toMatchObject({ status: 'AVAILABLE', orderId: null });
    await order({ loyaltyRewardId: rewardId });
    expect(await reward()).toMatchObject({ status: 'REDEEMED' });
  });

  it('não soma com desconto manual', async () => {
    await as('OWNER');
    const manualDiscount = { mode: 'FIXED' as const, value: 200, reasonCode: 'COURTESY' as const };
    const both = { manualDiscount, loyaltyRewardId: rewardId };
    const priced = await quote(both);
    expect(priced).toMatchObject({ total: 2_800, appliedLoyaltyRewardId: null });
    expect(priced.loyaltyBenefits?.[0]).toMatchObject({
      eligible: false,
      reason: 'Tire o desconto manual para usar o prêmio.',
    });
    await expect(order(both)).rejects.toThrow('Tire o desconto manual');
    expect(await reward()).toMatchObject({ status: 'AVAILABLE' });
  });

  it('avisa quando o pedido não chega ao mínimo', async () => {
    const other = await createReward(ana.identityId, 5_000);
    const priced = await quote({ loyaltyRewardId: other });
    expect(priced).toMatchObject({ total: 3_000, appliedLoyaltyRewardId: null });
    expect(priced.loyaltyBenefits?.find(({ id }) => id === other)?.reason).toContain('R$ 50,00');
  });

  it('com a opção desligada, o PDV segue como antes', async () => {
    await setOption(false);
    expect(await findPosLoyaltyCustomer(ana.phone)).toBeNull();
    expect((await quote({ loyaltyRewardId: rewardId })).loyaltyBenefits).toBeUndefined();
    await expect(order({ loyaltyRewardId: rewardId })).rejects.toThrow('não pode ser usado');
    expect(await reward()).toMatchObject({ status: 'AVAILABLE' });
  });

  it('prêmio já ganho vale com a Fidelidade pausada', async () => {
    await db.loyaltyProgram.update({ where: { id: programId }, data: { isActive: false } });
    await order({ loyaltyRewardId: rewardId });
    expect(await reward()).toMatchObject({ status: 'REDEEMED' });
  });

  it('recusa prêmio de outro cliente e cliente sem conta confirmada', async () => {
    const other = await createCustomer();
    const foreign = await createReward(other.identityId);
    await expect(order({ loyaltyRewardId: foreign })).rejects.toThrow('não está mais disponível');
    await db.customer.update({
      where: { id: other.customerId },
      data: {
        consumerIdentityId: null,
        consumerIdentityLinkedAt: null,
        consumerIdentityLinkProof: null,
      },
    });
    expect(await findPosLoyaltyCustomer(other.phone)).toBeNull();
  });

  it('quem não pode ver o contato do cliente não consulta nem usa', async () => {
    const { quoteFingerprint } = await quote({ loyaltyRewardId: rewardId });
    await as('KITCHEN');
    await expect(findPosLoyaltyCustomer(ana.phone)).rejects.toThrow('não pode consultar');
    await expect(order({ loyaltyRewardId: rewardId }, quoteFingerprint)).rejects.toThrow(
      'não pode usar o prêmio',
    );
  });

  it('o pedido do balcão conta quando é entregue e pago', async () => {
    const { id: orderId } = await order();
    await db.order.update({
      where: { id: orderId },
      data: {
        status: 'DELIVERED',
        paymentStatus: 'PAID',
        deliveredAt: new Date(),
        payment: { update: { status: 'PAID', paidAt: new Date() } },
      },
    });
    await db.$transaction((tx) => processLoyaltyForOrder(tx, { ...scope, orderId }));
    expect(await db.loyaltyContribution.count({ where: { orderId } })).toBe(1);
  });
});
