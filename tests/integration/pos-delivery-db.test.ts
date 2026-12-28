// @vitest-environment node
import { randomUUID } from 'node:crypto';

import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { posOrderSchema, posQuoteSchema } from '@/schemas/pos';

import { resolveTestDatabaseUrl } from '../support/local-database';

// Entrega lançada no PDV, com o que a tela manda, contra um Postgres de verdade.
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

describe.skipIf(!databaseUrl)('entrega lançada no PDV', { timeout: 30_000 }, async () => {
  vi.stubEnv('DATABASE_URL', databaseUrl ?? '');
  if (!databaseUrl) return;

  const { getDb } = await import('@/server/database/client');
  const { calculatePosQuote, createPosOrder } = await import('@/server/services/pos-order.service');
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
  const order = async (input: ReturnType<typeof intent>, extra: Record<string, unknown> = {}) =>
    createPosOrder(
      posOrderSchema.parse({
        ...input,
        paymentMethod: 'CASH',
        paidNow: false,
        saveCustomerData: false,
        expectedQuoteFingerprint: (await quote(input)).quoteFingerprint,
        idempotencyKey: randomUUID(),
        ...extra,
      }),
    );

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

  it('cria a entrega por região sem CEP, com a taxa da região', async () => {
    const created = await order(intent(), { saveCustomerData: true });
    const saved = await db.order.findUniqueOrThrow({ where: { id: created.id } });
    expect(saved).toMatchObject({
      subtotal: 3_000,
      deliveryFee: 500,
      total: 3_500,
      deliveryPostalCode: null,
    });
    expect(saved.deliveryAddress).toContain('Rua A');
    const address = await db.customerAddress.findFirstOrThrow({
      where: { tenantId: scope.tenantId },
    });
    expect(address.zipCode).toBeNull();

    // O endereço salvo sem CEP também serve para o próximo pedido.
    const next = await quote(
      intent({ customerAddressId: address.id }, { customerId: address.customerId }),
    );
    expect(next).toMatchObject({ canCheckout: true, deliveryFee: 500 });
  });

  it('CEP de outra região trava o pedido e diz o motivo', async () => {
    const input = intent({ postalCode: '49999-999' });
    expect(await quote(input)).toMatchObject({
      canCheckout: false,
      issues: [
        {
          code: 'OUTSIDE_DELIVERY_AREA',
          message: 'O CEP informado não pertence à região escolhida.',
        },
      ],
    });
    await expect(order(input)).rejects.toThrow('não pertence à região');
    expect(await db.order.count({ where: { storeId: scope.storeId } })).toBe(0);
  });

  it('loja que cobra por distância continua exigindo o CEP', async () => {
    await db.storeSettings.update({
      where: { storeId: scope.storeId },
      data: { deliveryFeeMode: 'DISTANCE' },
    });
    const input = intent({ deliveryZoneId: '' });
    expect(await quote(input)).toMatchObject({
      canCheckout: false,
      issues: [{ code: 'DELIVERY_ZONE_REQUIRED' }],
    });
    await expect(order(input)).rejects.toThrow('Informe o CEP');
  });

  it('trocar a região de um endereço salvo muda a taxa', async () => {
    const praia = await createZone('Praia', 900, '49100000', '49109999');
    await order(intent({ postalCode: '49000000' }), { saveCustomerData: true });
    const address = await db.customerAddress.findFirstOrThrow({
      where: { tenantId: scope.tenantId },
    });
    const changed = { deliveryZoneId: praia, postalCode: '49100000' };
    const customer = { customerId: address.customerId };
    // Com o endereço salvo ainda marcado, a taxa antiga valeria: por isso a tela o solta.
    expect(
      (await quote(intent({ ...changed, customerAddressId: address.id }, customer))).deliveryFee,
    ).toBe(500);
    expect((await quote(intent(changed, customer))).deliveryFee).toBe(900);
  });
});
