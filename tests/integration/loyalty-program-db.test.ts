// @vitest-environment node
import { randomUUID } from 'node:crypto';

import type { Prisma } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { resolveTestDatabaseUrl } from '../support/local-database';

// Salvar, pausar e ligar a regra da Fidelidade, contra um Postgres de verdade.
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

describe.skipIf(!databaseUrl)('regra da Fidelidade', { timeout: 30_000 }, async () => {
  vi.stubEnv('DATABASE_URL', databaseUrl ?? '');
  if (!databaseUrl) return;

  const { getDb } = await import('@/server/database/client');
  const { getLoyaltyDashboard, saveLoyaltyProgram, setLoyaltyProgramActive } =
    await import('@/server/services/loyalty.service');
  const db = getDb();
  let tenantId: string;
  let storeId: string;
  let productId: string;

  const actAs = (tenantRole: 'OWNER' | 'MANAGER') =>
    requireContext.mockResolvedValue({
      session: { tenantId, userId: null, tenantRole },
      store: {
        id: storeId,
        entitlement: { loyaltyEnabled: true, consumerIdentityEnabled: true },
      },
    });

  beforeEach(async () => {
    tenantId = (await db.tenant.create({ data: { name: 'Loja', status: 'ACTIVE' } })).id;
    storeId = (
      await db.store.create({
        data: { tenantId, name: 'Loja', slug: `s-${randomUUID()}`, status: 'OPEN' },
      })
    ).id;
    await db.storeEntitlement.create({
      data: {
        tenantId,
        storeId,
        loyaltyEnabled: true,
        consumerIdentityEnabled: true,
        loyaltyAdvancedRewardsEnabled: true,
      },
    });
    const category = await db.category.create({
      data: { tenantId, storeId, name: 'Doces' },
    });
    productId = (
      await db.product.create({
        data: {
          tenantId,
          storeId,
          categoryId: category.id,
          name: 'Brownie',
          basePrice: 800,
        },
      })
    ).id;
    actAs('OWNER');
  });

  const saveProductRule = () =>
    saveLoyaltyProgram({
      requiredOrders: 4,
      rewardType: 'FREE_PRODUCT',
      freeProductId: productId,
      validityDays: 60,
      minimumOrderValue: 2_000,
      minimumEarningValue: 1_500,
      isActive: true,
    });
  const versions = () =>
    db.loyaltyProgram.findMany({ where: { storeId }, orderBy: { version: 'asc' } });
  const sellOut = (isSoldOut: boolean) =>
    db.product.update({ where: { id: productId }, data: { isSoldOut } });

  it('pausa com o produto do prêmio esgotado, sem mudar mais nada', async () => {
    await saveProductRule();
    await sellOut(true);
    await setLoyaltyProgramActive(false);
    const [first, paused] = await versions();
    expect(first).toMatchObject({ version: 1, isActive: false });
    expect(paused).toMatchObject({
      version: 2,
      isActive: false,
      requiredOrders: 4,
      rewardType: 'FREE_PRODUCT',
      freeProductId: productId,
      freeProductNameSnapshot: 'Brownie',
      freeProductBaseValue: 800,
      validityDays: 60,
      minimumOrderValue: 2_000,
      minimumEarningValue: 1_500,
    });
  });

  it('não liga com o produto esgotado e liga quando ele volta', async () => {
    await saveProductRule();
    await sellOut(true);
    await setLoyaltyProgramActive(false);
    await expect(setLoyaltyProgramActive(true)).rejects.toThrow('Escolha um produto disponível');
    await sellOut(false);
    await setLoyaltyProgramActive(true);
    const active = (await versions()).filter((program) => program.isActive);
    expect(active).toHaveLength(1);
    expect(active[0]).toMatchObject({ version: 3, minimumEarningValue: 1_500 });
  });

  it('tocar duas vezes não cria outra versão', async () => {
    await saveProductRule();
    await Promise.all([setLoyaltyProgramActive(false), setLoyaltyProgramActive(false)]);
    expect(await versions()).toHaveLength(2);
  });

  it('não liga uma regra pausada que passou dos limites', async () => {
    await saveLoyaltyProgram({
      requiredOrders: 4,
      rewardValue: 5_000,
      minimumOrderValue: 2_000,
      isActive: false,
    });
    await expect(setLoyaltyProgramActive(true)).rejects.toThrow('Revise as informações');
    expect(await versions()).toHaveLength(1);
  });

  it('só o dono pausa, e sem regra não há o que ligar', async () => {
    await expect(setLoyaltyProgramActive(true)).rejects.toThrow('Escolha o prêmio');
    await saveProductRule();
    actAs('MANAGER');
    await expect(setLoyaltyProgramActive(false)).rejects.toThrow('Somente o proprietário');
    expect((await versions())[0]?.isActive).toBe(true);
  });

  describe('pedido médio da loja', () => {
    const DAY = 24 * 60 * 60 * 1_000;
    const sell = async (
      count: number,
      subtotal: number,
      { paymentStatus = 'PAID', ...data }: Partial<Prisma.OrderUncheckedCreateInput> = {},
    ) => {
      for (let index = 0; index < count; index += 1) {
        await db.order.create({
          data: {
            tenantId,
            storeId,
            customerName: 'Ana',
            customerPhone: '79999999999',
            status: 'DELIVERED',
            paymentStatus,
            paymentMethod: 'CASH',
            modality: 'PICKUP',
            subtotal,
            total: subtotal,
            idempotencyKey: randomUUID(),
            ...data,
            payment: {
              create: {
                method: 'CASH',
                status: paymentStatus,
                amount: data.total ?? subtotal,
                paidAt:
                  paymentStatus === 'PAID' || paymentStatus === 'REFUNDED' ? new Date() : null,
                cancelledAt: paymentStatus === 'CANCELLED' ? new Date() : null,
                ...(paymentStatus === 'REFUNDED'
                  ? {
                      refundedAt: new Date(),
                      refundAmount: subtotal,
                      refundMethod: 'CASH',
                      refundReasonCode: 'CUSTOMER_REQUEST',
                    }
                  : {}),
              },
            },
          },
        });
      }
    };
    const average = async () => (await getLoyaltyDashboard()).averageOrderValue;

    it('só aparece a partir de 10 pedidos', async () => {
      expect(await average()).toBeNull();
      await sell(9, 3_000);
      expect(await average()).toBeNull();
      await sell(1, 4_000);
      expect(await average()).toBe(3_100);
    });

    it('conta os itens de pedidos concluídos, pagos e recentes', async () => {
      await sell(10, 3_000, { deliveryFee: 900, discount: 500, total: 3_400 });
      await sell(1, 90_000, { status: 'CANCELLED', paymentStatus: 'CANCELLED' });
      await sell(1, 90_000, { paymentStatus: 'REFUNDED' });
      await sell(1, 90_000, { paymentStatus: 'PENDING' });
      await sell(1, 90_000, { createdAt: new Date(Date.now() - 91 * DAY) });
      expect(await average()).toBe(3_000);
    });

    it('vai só para o dono', async () => {
      await sell(10, 3_000);
      actAs('MANAGER');
      expect(await average()).toBeNull();
    });
  });
});
