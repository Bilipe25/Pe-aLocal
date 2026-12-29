// @vitest-environment node
import { randomUUID } from 'node:crypto';

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { resolveTestDatabaseUrl } from '../support/local-database';

// O que o cliente vê com a Fidelidade pausada e com o produto do prêmio fora do cardápio.
// Só roda com TEAM_TEST_DATABASE_URL local.
const databaseUrl = resolveTestDatabaseUrl(process.env.TEAM_TEST_DATABASE_URL);

vi.mock('@/server/services/store-context.service', () => ({ requireActiveStoreContext: vi.fn() }));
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

describe.skipIf(!databaseUrl)('Fidelidade vista pelo cliente', { timeout: 30_000 }, async () => {
  vi.stubEnv('DATABASE_URL', databaseUrl ?? '');
  if (!databaseUrl) return;

  const { getDb } = await import('@/server/database/client');
  const { getCheckoutLoyaltyRewards, getConsumerLoyaltyState, getConsumerLoyaltySummaryState } =
    await import('@/server/services/loyalty.service');
  const db = getDb();
  let scope: { tenantId: string; storeId: string; consumerIdentityId: string };
  let productId: string;
  let programId: string;
  let cycleId: string;

  const prize = {
    rewardType: 'FREE_PRODUCT' as const,
    freeProductNameSnapshot: 'Batata Frita',
    freeProductBaseValue: 1_590,
    minimumOrderValue: 0,
  };

  beforeEach(async () => {
    const tenantId = (await db.tenant.create({ data: { name: 'Loja', status: 'ACTIVE' } })).id;
    const storeId = (
      await db.store.create({
        data: { tenantId, name: 'Loja', slug: `s-${randomUUID()}`, status: 'OPEN' },
      })
    ).id;
    await db.storeEntitlement.create({
      data: { tenantId, storeId, loyaltyEnabled: true, consumerIdentityEnabled: true },
    });
    const consumerIdentityId = (
      await db.consumerIdentity.create({
        data: {
          phoneNormalized: `55799${Math.floor(1e7 + Math.random() * 9e7)}`,
          phoneVerifiedAt: new Date(),
        },
      })
    ).id;
    scope = { tenantId, storeId, consumerIdentityId };
    const category = await db.category.create({
      data: { tenantId, storeId, name: 'Porções' },
    });
    productId = (
      await db.product.create({
        data: {
          tenantId,
          storeId,
          categoryId: category.id,
          name: 'Batata Frita',
          basePrice: 1_890,
        },
      })
    ).id;
    programId = (
      await db.loyaltyProgram.create({
        data: {
          tenantId,
          storeId,
          version: 1,
          isActive: true,
          requiredOrders: 5,
          ...prize,
          freeProductId: productId,
        },
      })
    ).id;
    cycleId = await createCycle({ status: 'ACTIVE', progress: 2 });
  });

  async function createCycle(data: { status: 'ACTIVE' | 'COMPLETED'; progress: number }) {
    const cycle = await db.loyaltyCycle.create({
      data: {
        ...scope,
        programId,
        programVersion: 1,
        requiredOrders: 5,
        ...prize,
        freeProductId: productId,
        ...data,
        completedAt: data.status === 'COMPLETED' ? new Date() : null,
      },
    });
    return cycle.id;
  }

  async function createReward() {
    const completed = await createCycle({ status: 'COMPLETED', progress: 5 });
    return db.loyaltyReward.create({
      data: { ...scope, cycleId: completed, ...prize, freeProductId: productId },
    });
  }

  const pause = () =>
    db.loyaltyProgram.update({ where: { id: programId }, data: { isActive: false } });

  it('pausada, mostra os pedidos guardados em vez de esconder', async () => {
    await pause();
    expect(await getConsumerLoyaltyState(scope)).toMatchObject({
      paused: true,
      programActive: false,
      cycle: { progress: 2, requiredOrders: 5 },
      rewards: [],
    });
    expect(await getConsumerLoyaltySummaryState(scope)).toMatchObject({
      paused: true,
      program: null,
      cycle: { progress: 2 },
    });
  });

  it('pausada, não mostra nada a quem não juntou pedidos nem tem prêmio', async () => {
    await pause();
    await db.loyaltyCycle.update({ where: { id: cycleId }, data: { progress: 0 } });
    expect(await getConsumerLoyaltyState(scope)).toBeNull();
    expect(await getConsumerLoyaltySummaryState(scope)).toBeNull();
  });

  it('fora do plano não é pausa: o progresso continua escondido', async () => {
    await pause();
    await db.storeEntitlement.updateMany({
      where: { storeId: scope.storeId },
      data: { loyaltyEnabled: false },
    });
    expect(await getConsumerLoyaltyState(scope)).toBeNull();
    expect(await getConsumerLoyaltySummaryState(scope)).toBeNull();
  });

  it('ligada, continua como antes', async () => {
    expect(await getConsumerLoyaltyState(scope)).toMatchObject({
      paused: false,
      programActive: true,
      cycle: { progress: 2 },
    });
  });

  it('produto apagado vira desconto do valor guardado, sem mudar o registro', async () => {
    const saved = await createReward();
    await db.product.update({ where: { id: productId }, data: { archivedAt: new Date() } });

    const asDiscount = {
      id: saved.id,
      rewardType: 'FIXED_DISCOUNT',
      value: 1_590,
      freeProductId: null,
      replacedProductName: 'Batata Frita',
    };
    expect(await db.$transaction((tx) => getCheckoutLoyaltyRewards(tx, scope))).toMatchObject([
      asDiscount,
    ]);
    expect((await getConsumerLoyaltyState(scope))?.rewards).toMatchObject([asDiscount]);
    expect(await db.loyaltyReward.findUnique({ where: { id: saved.id } })).toEqual(saved);

    // Voltou ao cardápio antes do uso: o prêmio volta a ser o produto.
    await db.product.update({ where: { id: productId }, data: { archivedAt: null } });
    expect(await db.$transaction((tx) => getCheckoutLoyaltyRewards(tx, scope))).toMatchObject([
      { rewardType: 'FREE_PRODUCT', freeProductId: productId, freeProductState: 'AVAILABLE' },
    ]);
  });

  it('produto só esgotado continua sendo o prêmio', async () => {
    await createReward();
    await db.product.update({ where: { id: productId }, data: { isSoldOut: true } });
    expect(await db.$transaction((tx) => getCheckoutLoyaltyRewards(tx, scope))).toMatchObject([
      { rewardType: 'FREE_PRODUCT', freeProductState: 'SOLD_OUT', replacedProductName: null },
    ]);
  });
});
