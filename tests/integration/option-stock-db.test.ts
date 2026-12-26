// @vitest-environment node
import { randomUUID } from 'node:crypto';

import type { TenantRole } from '@prisma/client';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { resolveTestDatabaseUrl } from '../support/local-database';

// "Acabou hoje" contra um Postgres de verdade: painel, cardápio, cotação, envio,
// "Pedir de novo" e catálogo da equipe. Só roda com TEAM_TEST_DATABASE_URL local.
const databaseUrl = resolveTestDatabaseUrl(process.env.TEAM_TEST_DATABASE_URL);

const DAYS = [
  'MONDAY',
  'TUESDAY',
  'WEDNESDAY',
  'THURSDAY',
  'FRIDAY',
  'SATURDAY',
  'SUNDAY',
] as const;

const state = vi.hoisted(() => ({ authUserId: '' }));
const pusher = vi.hoisted(() => ({ stock: vi.fn(async () => undefined) }));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined, set: () => undefined }),
  headers: async () => new Headers(),
}));
vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
  updateTag: vi.fn(),
  unstable_cache: (load: unknown) => load,
}));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: {
      getClaims: async () => ({ data: { claims: { sub: state.authUserId } }, error: null }),
    },
  }),
}));
vi.mock('@/lib/pusher/server', () => ({
  notifyTeamAccessChanged: vi.fn(),
  triggerCatalogStockUpdated: pusher.stock,
  triggerDiningRoomUpdated: vi.fn(async () => undefined),
  triggerOrderUpdated: vi.fn(async () => undefined),
  triggerPaymentUpdated: vi.fn(async () => undefined),
}));
vi.mock('@/server/database/client', async () => {
  const { PrismaPg } = await import('@prisma/adapter-pg');
  const { PrismaClient } = await import('@prisma/client');
  let client: InstanceType<typeof PrismaClient> | undefined;
  return {
    getDb: () =>
      (client ??= new PrismaClient({
        adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL, max: 8 }),
      })),
  };
});

describe.skipIf(!databaseUrl)('Acabou hoje no banco', { timeout: 30_000 }, async () => {
  vi.stubEnv('DATABASE_URL', databaseUrl ?? '');
  vi.stubEnv('DIRECT_URL', databaseUrl ?? '');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://exemplo.supabase.co');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_teste');
  vi.stubEnv('TEAM_PIN_SECRET', 'segredo-de-teste-com-mais-de-32-caracteres');
  if (!databaseUrl) return;

  const { getDb } = await import('@/server/database/client');
  const { listOptionStockAction, pauseOptionsTodayAction, resumeOptionsAction } =
    await import('@/features/catalog/option-stock-actions');
  const { getOptionStockSummary } = await import('@/server/services/option-stock.service');
  const { getStoreStockEffect } = await import('@/server/queries/out-of-stock');
  const { getPublicCatalog, getPublicProductDetail } =
    await import('@/server/queries/public-store');
  const { calculateCheckoutQuote } = await import('@/server/services/checkout-quote.service');
  const { rebuildOrderIntentFromHistory } = await import('@/server/services/repeat-order.service');
  const { getStaffCatalog } = await import('@/server/services/pos-order.service');
  const { createOrder } = await import('@/server/repositories/order.repository');
  const db = getDb();

  type Shop = Awaited<ReturnType<typeof createShop>>;
  let shop: Shop;

  async function createShop() {
    const { id: tenantId } = await db.tenant.create({
      data: { name: 'Burger do Zé', status: 'ACTIVE' },
    });
    const { id: storeId, slug } = await db.store.create({
      data: {
        tenantId,
        name: 'Burger do Zé',
        slug: `s-${randomUUID()}`,
        status: 'OPEN',
        phone: '79998601651',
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
          create: DAYS.map((dayOfWeek) => ({ dayOfWeek, openTime: '00:00', closeTime: '23:59' })),
        },
        settings: {
          create: {
            acceptsCash: true,
            acceptsPix: false,
            pickupEnabled: true,
            deliveryEnabled: false,
          },
        },
      },
    });
    const category = await db.category.create({ data: { tenantId, storeId, name: 'Lanches' } });
    const product = async (
      name: string,
      group: { title: string; isRequired?: boolean; minSelections?: number },
      options: { name: string; price: number; isAvailable?: boolean }[],
    ) => {
      const created = await db.product.create({
        data: {
          tenantId,
          storeId,
          categoryId: category.id,
          name,
          basePrice: 2_000,
          optionGroups: {
            create: { maxSelections: 3, isMultiple: true, ...group, options: { create: options } },
          },
        },
        include: { optionGroups: { include: { options: true } } },
      });
      const all = created.optionGroups[0]!.options;
      return {
        id: created.id,
        option: (label: string) => all.find((option) => option.name === label)!.id,
      };
    };
    return {
      tenantId,
      storeId,
      slug,
      burger: await product('X-Burger', { title: 'Adicionais' }, [
        { name: 'Bacon', price: 400 },
        { name: 'Ovo', price: 200 },
      ]),
      salad: await product('X-Salada', { title: 'Extras' }, [
        { name: 'Bacon ', price: 500 },
        { name: 'Bacon extra', price: 700 },
        { name: 'Cheddar', price: 300, isAvailable: false },
      ]),
      combo: await product(
        'Prato do dia',
        { title: 'Escolha a carne', isRequired: true, minSelections: 1 },
        [{ name: 'Picanha', price: 0 }],
      ),
    };
  }

  async function as(role: TenantRole, at: Shop = shop) {
    const user = await db.user.create({
      data: {
        name: role,
        email: `${randomUUID()}@exemplo.com`,
        authUserId: randomUUID(),
        tenantMembers: { create: { tenantId: at.tenantId, role } },
      },
    });
    state.authUserId = user.authUserId!;
    return user.id;
  }

  const list = async () => {
    const result = await listOptionStockAction({ storeId: shop.storeId });
    if (!result.success) throw new Error(result.error.message);
    return result.data;
  };
  async function pause(name: string, confirmed = false) {
    const row = (await list()).available.find((item) => item.name === name)!;
    const result = await pauseOptionsTodayAction({
      storeId: shop.storeId,
      optionIds: row.optionIds,
      confirmed,
    });
    if (!result.success) throw new Error(result.error.message);
    return result.data;
  }
  // A mesma linha da sacola, da cotação ao envio.
  const lineId = randomUUID();
  const quote = (productId: string, optionIds: string[]) =>
    calculateCheckoutQuote(shop.slug, {
      modality: 'PICKUP',
      items: [{ lineId, productId, quantity: 2, notes: '', optionIds }],
    });

  const send = (optionIds: string[], fingerprint: string) =>
    createOrder({
      storeSlug: shop.slug,
      input: {
        modality: 'PICKUP',
        items: [{ lineId, productId: shop.burger.id, quantity: 2, notes: '', optionIds }],
        customerName: 'Maria',
        customerPhone: '(79) 99860-1651',
        paymentMethod: 'CASH',
        notes: '',
        expectedQuoteFingerprint: fingerprint,
        idempotencyKey: randomUUID(),
        saveCustomerData: false,
        identityMode: 'VISITOR',
      },
    } as unknown as Parameters<typeof createOrder>[0]);

  beforeAll(() => {
    for (const method of ['error', 'info', 'warn'] as const) {
      vi.spyOn(console, method).mockImplementation(() => {});
    }
  });
  beforeEach(async () => {
    pusher.stock.mockClear();
    shop = await createShop();
    await as('KITCHEN');
  });

  it('pausa todos os "Bacon" de uma vez, sem tocar em "Bacon extra", e registra quem fez', async () => {
    const userId = await as('KITCHEN');
    const before = await list();
    expect(before.available.map((row) => [row.name, row.products.length])).toEqual([
      ['Bacon', 2],
      ['Bacon extra', 1],
      ['Ovo', 1],
      ['Picanha', 1],
    ]);
    expect(before.available[0]).toMatchObject({ minPrice: 400, maxPrice: 500 });

    const paused = await pause('Bacon');
    expect(paused).toMatchObject({ status: 'PAUSED', name: 'Bacon' });
    const after = await list();
    expect(after.out.map((row) => row.name)).toEqual(['Bacon']);
    expect(after.available.map((row) => row.name)).toEqual(['Bacon extra', 'Ovo', 'Picanha']);
    expect(await getOptionStockSummary(shop)).toMatchObject({ names: ['Bacon'] });
    // O cadastro não muda: a pausa é só a data.
    expect(
      await db.productOption.count({
        where: { id: { in: after.out[0]!.optionIds }, isAvailable: true },
      }),
    ).toBe(2);
    expect(pusher.stock).toHaveBeenCalledWith(shop.storeId);

    const resumed = await resumeOptionsAction({
      storeId: shop.storeId,
      optionIds: after.out[0]!.optionIds,
      reason: 'ARRIVED',
    });
    expect(resumed.success).toBe(true);
    expect((await list()).out).toEqual([]);
    const audit = await db.auditLog.findMany({
      where: { storeId: shop.storeId, action: 'OPTION_UPDATED' },
      orderBy: { createdAt: 'asc' },
    });
    expect(audit.map((row) => [row.userId, (row.metadata as { change: string }).change])).toEqual([
      [userId, 'OUT_TODAY'],
      [userId, 'ARRIVED'],
    ]);
  });

  it('desfazer devolve só o que aquela pausa tirou', async () => {
    const first = shop.burger.option('Bacon');
    const until = new Date(Date.now() + 3_600_000);
    await db.productOption.update({ where: { id: first }, data: { unavailableUntil: until } });

    const paused = await pause('Bacon');
    if (paused.status !== 'PAUSED') throw new Error('não pausou');
    expect(paused.optionIds).toEqual([shop.salad.option('Bacon ')]);
    await resumeOptionsAction({
      storeId: shop.storeId,
      optionIds: paused.optionIds,
      reason: 'UNDO',
    });
    expect((await list()).out.map((row) => row.optionIds)).toEqual([[first]]);
  });

  it('volta sozinho quando a data chega', async () => {
    await pause('Bacon');
    const { out } = await list();
    await db.productOption.updateMany({
      where: { id: { in: out[0]!.optionIds } },
      data: { unavailableUntil: new Date(Date.now() - 1_000) },
    });
    expect((await list()).out).toEqual([]);
    expect((await quote(shop.burger.id, [shop.burger.option('Bacon')]))?.canCheckout).toBe(true);
  });

  it('grupo obrigatório sem opções: avisa antes, e o produto aparece esgotado', async () => {
    expect(await pause('Picanha')).toEqual({
      status: 'NEEDS_CONFIRMATION',
      name: 'Picanha',
      products: ['Prato do dia'],
    });
    expect((await list()).out).toEqual([]);

    await pause('Picanha', true);
    const catalog = await getPublicCatalog(shop.storeId, shop.tenantId);
    const soldOut = catalog
      .flatMap((category) => category.products)
      .filter((product) => product.isSoldOut)
      .map((product) => product.name);
    expect(soldOut).toEqual(['Prato do dia']);
    expect(
      (await getPublicProductDetail(shop.storeId, shop.tenantId, shop.combo.id))?.isSoldOut,
    ).toBe(true);
    const result = await quote(shop.combo.id, [shop.combo.option('Picanha')]);
    expect(result?.issues[0]?.missing).toMatchObject({ savingWithout: null, canSwap: false });
  });

  it('some do cardápio e muda o carimbo que o cardápio aberto confere', async () => {
    const before = await getStoreStockEffect(shop.storeId, shop.tenantId);
    await pause('Bacon');
    const detail = await getPublicProductDetail(shop.storeId, shop.tenantId, shop.burger.id);
    expect(detail?.optionGroups[0]?.options.map((option) => option.name)).toEqual(['Ovo']);
    expect(detail?.optionGroups[0]?.options[0]).not.toHaveProperty('unavailableUntil');
    expect((await getStoreStockEffect(shop.storeId, shop.tenantId)).stamp).not.toBe(before.stamp);
  });

  it('acaba com a sacola aberta: avisa, diz o preço sem ele e recusa o envio', async () => {
    const bacon = shop.burger.option('Bacon');
    const egg = shop.burger.option('Ovo');
    const open = await quote(shop.burger.id, [bacon, egg]);
    expect(open).toMatchObject({ canCheckout: true, subtotal: 5_200 });

    await pause('Bacon');
    const changed = await quote(shop.burger.id, [bacon, egg]);
    expect(changed?.canCheckout).toBe(false);
    expect(changed?.issues).toEqual([
      expect.objectContaining({
        code: 'OPTION_UNAVAILABLE',
        message: 'X-Burger: Bacon acabou hoje.',
        missing: { options: [{ id: bacon, name: 'Bacon' }], savingWithout: 400, canSwap: true },
      }),
    ]);
    expect((await quote(shop.burger.id, [egg]))?.subtotal).toBe(4_400);

    await expect(send([bacon, egg], open!.quoteFingerprint)).rejects.toMatchObject({
      code: 'QUOTE_CHANGED',
      message: 'X-Burger: Bacon acabou hoje.',
    });
    // Mesmo com a cotação já atualizada, o servidor não aceita o item.
    await expect(send([bacon, egg], changed!.quoteFingerprint)).rejects.toMatchObject({
      code: 'OPTION_UNAVAILABLE',
    });
    expect(await db.order.count({ where: { storeId: shop.storeId } })).toBe(0);
  });

  it('pedido enviado não muda, e "Pedir de novo" traz o item sem o adicional, avisando', async () => {
    const bacon = shop.burger.option('Bacon');
    const optionIds = [bacon, shop.burger.option('Ovo')];
    const open = await quote(shop.burger.id, optionIds);
    const order = await send(optionIds, open!.quoteFingerprint);
    await pause('Bacon');

    const result = await rebuildOrderIntentFromHistory({
      tenantId: shop.tenantId,
      storeId: shop.storeId,
      orderId: order.id,
    });
    expect(result).toMatchObject({
      issues: [],
      readyItems: [
        { selectedOptions: [{ name: 'Ovo' }], unitPrice: 2_200, missingOptions: ['Bacon'] },
      ],
    });
    expect(await db.orderItemOption.count({ where: { optionId: bacon } })).toBe(1);
    expect(await db.order.findUnique({ where: { id: order.id } })).toMatchObject({
      subtotal: 5_200,
    });
  });

  it('PDV e garçom continuam vendo o adicional, marcado', async () => {
    await pause('Bacon');
    const { products } = await getStaffCatalog({
      tenantId: shop.tenantId,
      storeId: shop.storeId,
    });
    expect(products).toHaveLength(3);
    const burger = products.find((product) => product.id === shop.burger.id)!;
    expect(burger.optionGroups[0]!.options.map((option) => [option.name, option.outToday])).toEqual(
      expect.arrayContaining([
        ['Bacon', true],
        ['Ovo', false],
      ]),
    );
    expect(burger.isSoldOut).toBe(false);
  });

  it('confere papel, loja e nome no servidor', async () => {
    const optionIds = [shop.burger.option('Bacon')];
    for (const role of ['WAITER', 'COURIER'] as const) {
      await as(role);
      expect((await listOptionStockAction({ storeId: shop.storeId })).success).toBe(false);
      expect(
        (await pauseOptionsTodayAction({ storeId: shop.storeId, optionIds, confirmed: true }))
          .success,
      ).toBe(false);
    }
    for (const role of ['OWNER', 'MANAGER', 'ATTENDANT', 'KITCHEN'] as const) {
      await as(role);
      expect((await listOptionStockAction({ storeId: shop.storeId })).success).toBe(true);
    }

    // Outra loja: nem vê, nem pausa, nem religa.
    const other = await createShop();
    await as('OWNER', other);
    expect(
      (await pauseOptionsTodayAction({ storeId: shop.storeId, optionIds, confirmed: true }))
        .success,
    ).toBe(false);
    expect(
      (await pauseOptionsTodayAction({ storeId: other.storeId, optionIds, confirmed: true }))
        .success,
    ).toBe(false);
    expect(
      await db.productOption.count({
        where: { id: { in: optionIds }, unavailableUntil: { not: null } },
      }),
    ).toBe(0);

    await as('OWNER');
    const mixed = await pauseOptionsTodayAction({
      storeId: shop.storeId,
      optionIds: [...optionIds, shop.burger.option('Ovo')],
      confirmed: true,
    });
    expect(mixed).toMatchObject({ success: false });
  });
});
