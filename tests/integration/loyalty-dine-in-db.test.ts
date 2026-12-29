// @vitest-environment node
import { randomBytes, randomUUID } from 'node:crypto';

import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { resolveTestDatabaseUrl } from '../support/local-database';

// Pedido do QR da mesa contando para a Fidelidade, contra um Postgres de verdade.
// Só roda com TEAM_TEST_DATABASE_URL local.
const databaseUrl = resolveTestDatabaseUrl(process.env.TEAM_TEST_DATABASE_URL);

vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
  updateTag: vi.fn(),
  unstable_cache: (load: unknown) => load,
}));
vi.mock('@/lib/pusher/server', () => ({}));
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

describe.skipIf(!databaseUrl)('fidelidade na mesa', { timeout: 30_000 }, async () => {
  vi.stubEnv('DATABASE_URL', databaseUrl ?? '');
  if (!databaseUrl) return;

  const { getDb } = await import('@/server/database/client');
  const { createOrder } = await import('@/server/repositories/order.repository');
  const { calculateCheckoutQuote } = await import('@/server/services/checkout-quote.service');
  const { resolveDiningTableContext } = await import('@/server/services/dining-table.service');
  const { getDineInEarningRule } = await import('@/server/services/dine-in-loyalty.service');
  const { processLoyaltyForOrder } = await import('@/server/services/loyalty.service');
  const db = getDb();

  let scope: { tenantId: string; storeId: string };
  let productId: string;
  let programId: string;
  let tableToken: string;
  let ana: { customerId: string; identityId: string; session: string };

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
    const entitlement = {
      dineInQrEnabled: true,
      loyaltyEnabled: true,
      consumerIdentityEnabled: true,
    };
    await db.storeEntitlement.upsert({
      where: { storeId },
      create: { tenantId, storeId, ...entitlement },
      update: entitlement,
    });
    return { tenantId, storeId };
  }

  async function createTable(label: string) {
    const publicToken = randomBytes(32).toString('base64url');
    await db.storeDiningTable.create({
      data: { ...scope, label, labelNormalized: label.toLowerCase(), publicToken },
    });
    return publicToken;
  }

  async function createCustomer(withRecord = true) {
    const phone = `55799${Math.floor(1e7 + Math.random() * 9e7)}`;
    const identity = await db.consumerIdentity.create({
      data: { phoneNormalized: phone, phoneVerifiedAt: new Date() },
    });
    const session = randomBytes(32).toString('hex');
    await db.consumerSession.create({
      data: {
        consumerIdentityId: identity.id,
        tokenHash: session,
        expiresAt: new Date(Date.now() + 3_600_000),
      },
    });
    const customer = withRecord
      ? await db.customer.create({
          data: {
            tenantId: scope.tenantId,
            name: 'Ana Ribeiro',
            phone,
            phoneNormalized: phone,
            consumerIdentityId: identity.id,
            consumerIdentityLinkedAt: new Date(),
            consumerIdentityLinkProof: 'ORDER_PUBLIC_TOKEN',
          },
        })
      : null;
    return { customerId: customer?.id ?? '', identityId: identity.id, session };
  }

  const ask = async (
    session: string | null = ana.session,
    { token = tableToken, idempotencyKey = randomUUID() as string } = {},
  ) => {
    const items = [
      {
        kind: 'PRODUCT' as const,
        lineId: '20000000-0000-4000-8000-000000000001',
        productId,
        quantity: 1,
        notes: '',
        optionIds: [],
      },
    ];
    const table = (await resolveDiningTableContext(token))!;
    const quote = await calculateCheckoutQuote(
      table.store.slug,
      { items, modality: 'DINE_IN' } as never,
      { diningTable: table },
    );
    const { id } = await createOrder({
      input: {
        items,
        customerName: 'Aninha',
        paymentMethod: 'CASH',
        notes: '',
        expectedQuoteFingerprint: quote!.quoteFingerprint,
        idempotencyKey,
      } as never,
      tableToken: token,
      consumerSessionTokenHash: session,
    });
    return db.order.findUniqueOrThrow({ where: { id } });
  };

  const project = (orderId: string) =>
    db.$transaction((tx) => processLoyaltyForOrder(tx, { ...scope, orderId }));
  const pay = (orderId: string) =>
    db.order.update({
      where: { id: orderId },
      data: {
        status: 'DELIVERED',
        deliveredAt: new Date(),
        paymentStatus: 'PAID',
        payment: { update: { status: 'PAID', paidAt: new Date() } },
      },
    });
  async function finish(orderId: string) {
    await pay(orderId);
    return project(orderId);
  }
  async function refund(orderId: string) {
    await db.order.update({
      where: { id: orderId },
      data: {
        paymentStatus: 'REFUNDED',
        payment: {
          update: {
            status: 'REFUNDED',
            refundedAt: new Date(),
            refundAmount: 3_000,
            refundMethod: 'CASH',
            refundReasonCode: 'CUSTOMER_REQUEST',
          },
        },
      },
    });
    return project(orderId);
  }
  const points = async (identityId = ana.identityId) =>
    (
      await db.loyaltyCycle.findFirst({
        where: { ...scope, consumerIdentityId: identityId, status: 'ACTIVE' },
      })
    )?.progress ?? 0;
  const leave = () =>
    db.diningTableSession.updateMany({
      where: { ...scope, status: 'OPEN' },
      data: { status: 'CLOSED', closedAt: new Date() },
    });

  beforeAll(() => {
    for (const method of ['error', 'info', 'warn'] as const) {
      vi.spyOn(console, method).mockImplementation(() => {});
    }
  });

  beforeEach(async () => {
    scope = await createStore();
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
          dineInEarningEnabled: true,
          createdAt: new Date(Date.now() - 60_000),
        },
      })
    ).id;
    tableToken = await createTable('Mesa 01');
    ana = await createCustomer();
  });

  it('liga o pedido à ficha, com o nome digitado, e conta só depois de concluído e pago', async () => {
    const order = await ask();
    expect(order).toMatchObject({
      customerId: ana.customerId,
      customerName: 'Aninha',
      customerPhone: null,
      origin: 'DINE_IN_QR',
    });
    expect(await project(order.id)).toMatchObject({ credited: false });
    expect(await finish(order.id)).toMatchObject({ credited: true });
    expect(await points()).toBe(1);
  });

  it('com a opção desligada, o pedido continua sem cliente e não conta', async () => {
    await db.loyaltyProgram.update({
      where: { id: programId },
      data: { dineInEarningEnabled: false },
    });
    const order = await ask();
    expect(order.customerId).toBeNull();
    await finish(order.id);
    expect(await points()).toBe(0);
    expect(await getDineInEarningRule({ ...scope, consumerIdentityId: ana.identityId })).toBeNull();
  });

  it('sem conta, com a sessão vencida ou sem ficha na loja, o pedido passa sem cliente', async () => {
    const stranger = await createCustomer(false);
    expect((await ask(null)).customerId).toBeNull();
    expect((await ask(stranger.session)).customerId).toBeNull();
    await db.consumerSession.updateMany({
      where: { tokenHash: ana.session },
      data: {
        createdAt: new Date(Date.now() - 60_000),
        expiresAt: new Date(Date.now() - 1_000),
      },
    });
    expect((await ask()).customerId).toBeNull();
  });

  it('cada visita vale um pedido, e a visita seguinte vale outro', async () => {
    const [first, second] = [await ask(), await ask()];
    expect(second.diningTableSessionId).toBe(first.diningTableSessionId);
    await finish(first.id);
    expect(await finish(second.id)).toEqual({
      credited: false,
      reason: 'visit_already_credited',
    });
    expect(await points()).toBe(1);
    await leave();
    await finish((await ask()).id);
    expect(await points()).toBe(2);
  });

  it('duas pessoas na mesma mesa ganham cada uma o seu ponto', async () => {
    const bia = await createCustomer();
    await finish((await ask()).id);
    await finish((await ask(bia.session)).id);
    expect([await points(), await points(bia.identityId)]).toEqual([1, 1]);
  });

  it('o valor mínimo olha a soma das rodadas da visita', async () => {
    await db.loyaltyProgram.update({
      where: { id: programId },
      data: { minimumEarningValue: 5_000 },
    });
    const [first, second] = [await ask(), await ask()];
    expect(await finish(first.id)).toEqual({ credited: false, reason: 'below_minimum' });
    expect(await finish(second.id)).toMatchObject({ credited: true });
    // Sem a outra rodada, a visita deixa de alcançar o mínimo.
    await refund(first.id);
    expect(await points()).toBe(0);
  });

  it('reembolsar uma rodada mantém o ponto; reembolsar todas tira uma vez só', async () => {
    const [first, second] = [await ask(), await ask()];
    await finish(first.id);
    await finish(second.id);
    await refund(first.id);
    expect(await points()).toBe(1);
    await refund(second.id);
    await project(first.id);
    await project(second.id);
    expect(await points()).toBe(0);
    expect(await db.loyaltyContributionReversal.count({ where: scope })).toBe(1);
  });

  it('avisos ao mesmo tempo e repetidos dão um ponto só', async () => {
    const [first, second] = [await ask(), await ask()];
    await pay(first.id);
    await pay(second.id);
    await Promise.all([project(first.id), project(second.id), project(first.id)]);
    expect(await points()).toBe(1);
  });

  it('repetir o envio devolve o mesmo pedido mesmo se a pessoa saiu da conta', async () => {
    const idempotencyKey = randomUUID();
    const order = await ask(ana.session, { idempotencyKey });
    const again = await ask(null, { idempotencyKey });
    expect(again.id).toBe(order.id);
    expect(again.customerId).toBe(ana.customerId);
  });

  it('pedido de mesa lançado pela equipe conta um a um até a loja ligar a opção', async () => {
    const launched = async () => {
      const order = await ask();
      await db.order.update({ where: { id: order.id }, data: { origin: 'POS' } });
      return order.id;
    };
    const orders = [await launched(), await launched(), await launched()];
    await db.loyaltyProgram.update({
      where: { id: programId },
      data: { dineInEarningEnabled: false },
    });
    await finish(orders[0]!);
    await finish(orders[1]!);
    expect(await points()).toBe(2);
    await refund(orders[0]!);
    expect(await points()).toBe(1);
    await db.loyaltyProgram.update({
      where: { id: programId },
      data: { dineInEarningEnabled: true },
    });
    await finish(orders[2]!);
    expect(await points()).toBe(1);
  });
});
