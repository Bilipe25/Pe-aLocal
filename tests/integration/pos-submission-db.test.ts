// @vitest-environment node
import { randomUUID } from 'node:crypto';

import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { posOrderSchema, posQuoteSchema, type PosOrderInput } from '@/schemas/pos';

import { resolveTestDatabaseUrl } from '../support/local-database';

// Envio repetido, com resposta perdida ou ao mesmo tempo, contra um Postgres de verdade.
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
vi.mock('@/server/auth', () => ({ requireTenantStoreAccess: requireContext }));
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

describe.skipIf(!databaseUrl)('envio do PDV sem duplicar', { timeout: 30_000 }, async () => {
  vi.stubEnv('DATABASE_URL', databaseUrl ?? '');
  if (!databaseUrl) return;

  const { getDb } = await import('@/server/database/client');
  const { calculatePosQuote, createPosOrder } = await import('@/server/services/pos-order.service');
  const { findPosSubmission } = await import('@/server/services/pos-submission.service');
  const db = getDb();

  let scope: { tenantId: string; storeId: string };
  let productId: string;
  let centro: string;

  const createZone = async (
    name: string,
    fee: number,
    postalCodeStart: string,
    postalCodeEnd: string,
  ) => {
    const zone = await db.deliveryZone.create({ data: { ...scope, name, fee } });
    await db.deliveryZonePostalRange.create({
      data: { ...scope, deliveryZoneId: zone.id, postalCodeStart, postalCodeEnd },
    });
    return zone.id;
  };

  /** O pedido como a tela manda: campo vazio vai como texto vazio. */
  const intent = (address: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) => ({
    modality: 'DELIVERY',
    customerName: 'Ana Ribeiro',
    customerPhone: '(79) 98888-0001',
    deliveryAddress: {
      deliveryZoneId: centro,
      postalCode: '',
      street: 'Rua A',
      number: '10',
      complement: '',
      neighborhood: 'Centro',
      city: 'Aracaju',
      state: 'SE',
      reference: '',
      label: 'OTHER',
      ...address,
    },
    items: [
      { kind: 'PRODUCT', lineId: randomUUID(), productId, quantity: 1, notes: '', optionIds: [] },
    ],
    notes: '',
    ...extra,
  });
  const quote = async (input: ReturnType<typeof intent>) =>
    (await calculatePosQuote(posQuoteSchema.parse(input))).quote;

  beforeAll(() => {
    for (const method of ['error', 'info', 'warn'] as const) {
      vi.spyOn(console, method).mockImplementation(() => {});
    }
  });

  beforeEach(async () => {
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
            deliveryEnabled: true,
            deliveryFeeMode: 'ZONES',
          },
        },
      },
    });
    scope = { tenantId, storeId };
    await db.storeEntitlement.upsert({
      where: { storeId },
      create: { ...scope, posEnabled: true },
      update: { posEnabled: true },
    });
    const user = await db.user.create({
      data: { name: 'Equipe', email: `${randomUUID()}@exemplo.com` },
    });
    const category = await db.category.create({ data: { ...scope, name: 'Lanches' } });
    productId = (
      await db.product.create({
        data: { ...scope, categoryId: category.id, name: 'X-Bacon', basePrice: 3_000 },
      })
    ).id;
    centro = await createZone('Centro', 500, '49000000', '49009999');
    requireContext.mockResolvedValue({
      session: {
        userId: user.id,
        name: 'Equipe',
        tenantId,
        tenantRole: 'OWNER',
        permissionOverrides: {},
      },
      store: await db.store.findUniqueOrThrow({
        where: { id: storeId },
        include: { entitlement: true },
      }),
    });
  });

  const orders = () => db.order.count({ where: { storeId: scope.storeId } });
  const payload = async (extra: Record<string, unknown> = {}) => {
    const input = intent();
    return posOrderSchema.parse({
      ...input,
      paymentMethod: 'PIX',
      paidNow: true,
      saveCustomerData: true,
      expectedQuoteFingerprint: (await quote(input)).quoteFingerprint,
      idempotencyKey: randomUUID(),
      ...extra,
    });
  };

  it('mesma chave com o mesmo conteúdo devolve o pedido que já existe', async () => {
    const input = await payload();
    const first = await createPosOrder(input);
    const second = await createPosOrder(input);
    expect(second).toMatchObject({ id: first.id, created: false });
    expect(await orders()).toBe(1);
  });

  it.each([
    [
      'quantidade',
      (input: PosOrderInput) => ({ ...input, items: [{ ...input.items[0]!, quantity: 2 }] }),
    ],
    [
      'forma de pagamento',
      (input: PosOrderInput) => ({ ...input, paymentMethod: 'CASH', paidNow: false }),
    ],
    ['recebimento', (input: PosOrderInput) => ({ ...input, paidNow: false })],
    [
      'endereço',
      (input: PosOrderInput) => ({
        ...input,
        deliveryAddress: { ...input.deliveryAddress!, number: '99' },
      }),
    ],
    ['observação', (input: PosOrderInput) => ({ ...input, notes: 'sem cebola' })],
    ['cliente', (input: PosOrderInput) => ({ ...input, customerName: 'Outra pessoa' })],
  ])('mesma chave com outro conteúdo é recusada: %s', async (_name, change) => {
    const input = await payload();
    const first = await createPosOrder(input);
    await expect(createPosOrder(change(input) as PosOrderInput)).rejects.toMatchObject({
      statusCode: 409,
      message: 'Esta tentativa de pedido já foi usada com outros dados.',
    });
    expect(await orders()).toBe(1);
    expect(await db.order.findFirstOrThrow({ where: { storeId: scope.storeId } })).toMatchObject({
      id: first.id,
      total: 3_500,
    });
  });

  it('cinco envios iguais ao mesmo tempo viram um pedido e um recebimento', async () => {
    const input = await payload();
    const results = await Promise.all(Array.from({ length: 5 }, () => createPosOrder(input)));
    expect(new Set(results.map((result) => result.id)).size).toBe(1);
    expect(results.filter((result) => result.created)).toHaveLength(1);
    expect(await orders()).toBe(1);
    const payments = await db.payment.findMany({ where: { order: { storeId: scope.storeId } } });
    expect(payments).toHaveLength(1);
    expect(payments[0]).toMatchObject({ status: 'PAID', amount: 3_500 });
  });

  it('a conferência acha o pedido pela chave, e só para quem enviou', async () => {
    const input = await payload();
    const lookup = () => findPosSubmission({ storeId: scope.storeId, key: input.idempotencyKey });
    expect((await lookup()).order).toBeNull();
    const created = await createPosOrder(input);
    expect((await lookup()).order).toMatchObject({
      id: created.id,
      orderNumber: created.orderNumber,
    });
    const context = await requireContext();
    requireContext.mockResolvedValue({
      ...context,
      session: { ...context.session, userId: randomUUID() },
    });
    expect((await lookup()).order).toBeNull();
  });

  it('a conferência espera o envio que está sendo gravado naquele instante', async () => {
    const input = await payload();
    let finish: () => void = () => undefined;
    const held = new Promise<void>((resolve) => (finish = resolve));
    let locked: () => void = () => undefined;
    const ready = new Promise<void>((resolve) => (locked = resolve));
    const writing = db.$transaction(async (tx) => {
      await tx.$executeRaw`
        SELECT pg_advisory_xact_lock(hashtextextended(${`${scope.storeId}:${input.idempotencyKey}`}, 0))
      `;
      locked();
      await held;
    });
    await ready;
    let answered = false;
    const lookup = findPosSubmission({ storeId: scope.storeId, key: input.idempotencyKey }).then(
      () => (answered = true),
    );
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(answered).toBe(false);
    finish();
    await Promise.all([writing, lookup]);
    expect(answered).toBe(true);
  });

  it('balcão desligado depois da venda: o reenvio é recusado, mas a conferência acha o pedido', async () => {
    const terminal = await db.storePosTerminal.create({
      data: { ...scope, name: 'Balcão 01', nameNormalized: 'balcao 01' },
    });
    const input = await payload({ posTerminalId: terminal.id });
    const created = await createPosOrder(input);
    await db.storePosTerminal.update({ where: { id: terminal.id }, data: { isActive: false } });
    await expect(createPosOrder(input)).rejects.toThrow('inativo');
    expect(
      (await findPosSubmission({ storeId: scope.storeId, key: input.idempotencyKey })).order?.id,
    ).toBe(created.id);
    expect(await orders()).toBe(1);
  });

  it('duas pessoas vendendo juntas, com chaves diferentes, viram dois pedidos', async () => {
    const [first, second] = [await payload(), await payload()];
    const results = await Promise.all([createPosOrder(first), createPosOrder(second)]);
    expect(new Set(results.map((result) => result.orderNumber)).size).toBe(2);
    expect(await orders()).toBe(2);
  });
});
