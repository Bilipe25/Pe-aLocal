// @vitest-environment node
import { randomBytes, randomUUID } from 'node:crypto';

import type { PaymentMethodType, Prisma } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';

import { resolveTestDatabaseUrl } from '../support/local-database';

// Um dia de exemplo com tudo o que costuma separar um número do outro: Visão geral,
// Histórico, Relatórios e IA precisam dar o mesmo valor, e a diferença para o Fechamento
// precisa ter explicação. Só roda com TEAM_TEST_DATABASE_URL de um banco local descartável.
const databaseUrl = resolveTestDatabaseUrl(process.env.TEAM_TEST_DATABASE_URL);

vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
  unstable_cache: <T>(operation: T) => operation,
}));
vi.mock('@/server/database/client', async () => {
  const { PrismaPg } = await import('@prisma/adapter-pg');
  const { PrismaClient } = await import('@prisma/client');
  let client: InstanceType<typeof PrismaClient> | undefined;
  return {
    getDb: () =>
      (client ??= new PrismaClient({
        adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL, max: 1 }),
      })),
  };
});

const DAYS = [
  'MONDAY',
  'TUESDAY',
  'WEDNESDAY',
  'THURSDAY',
  'FRIDAY',
  'SATURDAY',
  'SUNDAY',
] as const;
const DAY = '2026-12-26';
const at = (time: string, date = DAY) => new Date(`${date}T${time}:00.000-03:00`);
/** Fim da noite de sábado: já é domingo no calendário, mas a loja fecha às 2h. */
const NOW = at('01:30', '2026-12-27');

describe.skipIf(!databaseUrl)('vendas da loja no banco', { timeout: 60_000 }, async () => {
  vi.stubEnv('DATABASE_URL', databaseUrl ?? '');
  vi.stubEnv('DIRECT_URL', databaseUrl ?? '');
  if (!databaseUrl) return;

  const { getDb } = await import('@/server/database/client');
  const { getSalesOfDay, getStoreSchedule } = await import('@/server/services/store-sales.service');
  const { getPartialReports } = await import('@/server/services/reports.service');
  const { getDailyOrderMetrics, getOrderBoardSnapshot } =
    await import('@/server/services/order-query.service');
  const { getStoreDayView } = await import('@/server/services/store-day.service');
  const { createStoreToolbox } = await import('@/server/services/ai-store-tools.service');
  const db = getDb();

  async function createStore() {
    const tenant = await db.tenant.create({ data: { name: 'Burger do Zé', status: 'ACTIVE' } });
    const store = await db.store.create({
      data: {
        tenantId: tenant.id,
        name: 'Burger do Zé',
        slug: `s-${randomUUID()}`,
        status: 'OPEN',
        timeZone: 'America/Sao_Paulo',
        openingHours: {
          create: DAYS.map((dayOfWeek) => ({
            dayOfWeek,
            openTime: '11:00',
            closeTime: '02:00',
          })),
        },
      },
    });
    const scope = { tenantId: tenant.id, storeId: store.id };
    await db.storeClosingSettings.create({
      data: { ...scope, enabled: true, enabledAt: at('12:00', '2026-12-20') },
    });
    const schedule = await getStoreSchedule(scope);
    return { ...scope, timeZone: store.timeZone, schedule, operationalSlaEnabled: false };
  }
  type Shop = Awaited<ReturnType<typeof createStore>>;

  let number = 0;
  function orderData(
    shop: Shop,
    total: number,
    createdAt: Date,
    data: Partial<Prisma.OrderUncheckedCreateInput> = {},
  ) {
    number += 1;
    return {
      id: randomUUID(),
      tenantId: shop.tenantId,
      storeId: shop.storeId,
      orderNumber: number,
      idempotencyKey: randomUUID(),
      modality: 'PICKUP',
      customerName: 'Cliente',
      customerPhone: '5511900001111',
      customerPhoneNormalized: '5511900001111',
      subtotal: total,
      total,
      paymentMethod: 'PIX',
      paymentStatus: 'PAID',
      status: 'DELIVERED',
      createdAt,
      statusChangedAt: createdAt,
      operationalStartedAt: createdAt,
      ...data,
    } satisfies Prisma.OrderUncheckedCreateInput;
  }

  async function order(
    shop: Shop,
    total: number,
    createdAt: Date,
    data: Partial<Prisma.OrderUncheckedCreateInput> = {},
    payment: Partial<Prisma.PaymentUncheckedCreateWithoutOrderInput> = {},
  ) {
    const row = orderData(shop, total, createdAt, data);
    await db.order.create({
      data: {
        ...row,
        items: {
          create: {
            position: 0,
            productId: 'x-burger',
            productName: 'X-Burger',
            unitPrice: total,
            quantity: 1,
            itemTotal: total,
          },
        },
        payment: {
          create: {
            method: row.paymentMethod as PaymentMethodType,
            status: row.paymentStatus,
            amount: total,
            paidAt: ['PAID', 'REFUNDED'].includes(row.paymentStatus) ? createdAt : null,
            cancelledAt: row.paymentStatus === 'CANCELLED' ? createdAt : null,
            ...payment,
          },
        },
      },
    });
  }

  async function exampleDay(shop: Shop) {
    const delivery = (subtotal: number, discount = 0) =>
      ({ modality: 'DELIVERY', subtotal, discount, deliveryFee: 600 }) as const;
    await order(shop, 5580, at('12:10'), delivery(4980));
    await order(shop, 3680, at('12:40'), { paymentMethod: 'CARD_ON_DELIVERY' });
    // Cupom, desconto do balcão e prêmio da Fidelidade já saem do total.
    await order(shop, 6153, at('13:00'), { ...delivery(6170, 617), paymentMethod: 'CASH' });
    await order(shop, 3000, at('14:00'), {
      origin: 'POS',
      subtotal: 3380,
      discount: 380,
      paymentMethod: 'CASH',
    });
    await order(shop, 2890, at('15:00'), { origin: 'POS', paymentMethod: 'CARD_IN_PERSON' });
    await order(shop, 2590, at('16:00'), delivery(2990, 1000));
    // Mesa com dois pedidos, conta dividida e taxa de serviço de 10%.
    const store = { tenantId: shop.tenantId, storeId: shop.storeId };
    const table = await db.storeDiningTable.create({
      data: {
        ...store,
        label: 'Mesa 1',
        labelNormalized: 'mesa 1',
        publicToken: randomBytes(32).toString('base64url'),
      },
    });
    const session = await db.diningTableSession.create({
      data: {
        ...store,
        diningTableId: table.id,
        publicToken: randomBytes(32).toString('base64url'),
        status: 'CLOSED',
        openedAt: at('19:00'),
        lastOrderAt: at('19:40'),
        closedAt: at('20:30'),
        guestCount: 3,
        splitCount: 3,
        serviceFeeBasisPoints: 1000,
        serviceFeeCents: 973,
        splitSettledCents: 9730,
      },
    });
    const dineIn = {
      modality: 'DINE_IN',
      origin: 'DINE_IN_QR',
      customerName: null,
      customerPhone: null,
      customerPhoneNormalized: null,
      diningTableId: table.id,
      diningTableLabelSnapshot: 'Mesa 1',
      diningTableSessionId: session.id,
    } as const;
    await order(shop, 7950, at('19:00'), dineIn, { splitSettled: true, paidAt: at('20:30') });
    await order(shop, 1780, at('19:40'), dineIn, { splitSettled: true, paidAt: at('20:30') });
    for (const [index, amountCents] of [3568, 3568, 3567].entries()) {
      await db.diningSessionPayment.create({
        data: {
          ...store,
          diningTableSessionId: session.id,
          personNumber: index + 1,
          method: 'PIX',
          amountCents,
          status: 'CONFIRMED',
          idempotencyKey: randomUUID(),
          confirmedAt: at('20:29'),
        },
      });
    }
    await order(shop, 2990, at('17:00'), { status: 'CANCELLED', paymentStatus: 'CANCELLED' });
    await order(
      shop,
      2890,
      at('18:00'),
      { ...delivery(2290), paymentStatus: 'REFUNDED' },
      {
        refundedAt: at('18:50'),
        refundAmount: 2890,
        refundMethod: 'PIX',
        refundReasonCode: 'CUSTOMER_REQUEST',
      },
    );
    // Entregue e ainda não pago.
    await order(shop, 2880, at('20:00'), {
      ...delivery(2280),
      paymentMethod: 'CASH',
      paymentStatus: 'PENDING',
    });
    // Pix online: um esperando e outro que venceu. Nenhum dos dois chegou a ser pedido.
    const online = {
      ...delivery(4580),
      paymentStatus: 'PENDING',
      operationalStartedAt: null,
    } as const;
    const provider = { provider: 'MERCADO_PAGO' } as const;
    await order(shop, 5180, at('21:00'), { ...online, status: 'AWAITING_PAYMENT' }, provider);
    await order(
      shop,
      5180,
      at('21:10'),
      { ...online, status: 'CANCELLED', paymentStatus: 'CANCELLED' },
      provider,
    );
    // Pago e ainda na rua; e um da madrugada, que é da noite de sábado.
    await order(shop, 3090, at('23:30'), { ...delivery(2490), status: 'OUT_FOR_DELIVERY' });
    await order(shop, 3590, at('00:40', '2026-12-27'), delivery(2990));
    // Da noite de sexta: a madrugada dela e um que só foi pago no sábado.
    await order(shop, 2290, at('00:30'), { paymentMethod: 'CASH' });
    await order(shop, 1590, at('22:00', '2026-12-25'), {}, { paidAt: at('12:00') });
  }

  it('dá o mesmo número em todas as telas e explica a diferença do Fechamento', async () => {
    const shop = await createStore();
    const neighbour = await createStore();
    await exampleDay(shop);
    await order(neighbour, 77_77, at('13:00'));

    const sales = await getSalesOfDay(shop, shop.schedule, DAY);
    expect(sales).toEqual({
      orderCount: 11,
      salesCents: 431_83,
      completedCount: 10,
      pendingCount: 1,
      pendingCents: 28_80,
      cancelledCount: 1,
      cancelledCents: 29_90,
      refundedCount: 1,
      refundedCents: 28_90,
    });

    const access = {
      ...shop,
      userId: randomUUID(),
      tenantRole: 'OWNER',
      permissionOverrides: {},
    } as const;
    expect(await getDailyOrderMetrics(access, DAY)).toMatchObject({
      orderCount: 11,
      grossSales: 431_83,
      averageTicket: 39_26,
      pendingRevenue: 28_80,
      cancelledCount: 1,
    });

    const finished = { localDate: DAY, statuses: ['DELIVERED', 'CANCELLED'] as const };
    const history = async (more = {}) =>
      (
        await getOrderBoardSnapshot(access, {
          ...finished,
          statuses: [...finished.statuses],
          ...more,
        })
      ).history;
    expect(await history()).toMatchObject({ salesTotal: 431_83 });
    // Com filtro, a soma acompanha a lista.
    expect(await history({ modality: 'DINE_IN' })).toMatchObject({ salesTotal: 97_30 });

    for (const input of [
      { preset: 'TODAY' },
      { preset: 'CUSTOM', startLocalDate: DAY, endLocalDate: DAY },
    ] as const) {
      const report = await getPartialReports(
        shop,
        input,
        { products: true, modalities: true, series: true },
        NOW,
      );
      expect(report.summary).toMatchObject({
        salesCents: 431_83,
        orderCount: 11,
        averageTicketCents: 39_26,
        pendingCents: 28_80,
        cancelledOrders: 1,
        refundedOrders: 1,
      });
      expect(report.products.top[0]?.quantity).toBe(11);
      expect(report.modalities.reduce((total, item) => total + item.salesCents, 0)).toBe(431_83);
      expect(
        report.channels.map(({ label, orderCount, salesCents }) => [label, orderCount, salesCents]),
      ).toEqual([
        ['Entrega', 6, 238_83],
        ['Retirada', 1, 36_80],
        ['Balcão', 2, 58_90],
        ['Mesa', 2, 97_30],
      ]);
      expect(report.channels.reduce((total, item) => total + item.salesCents, 0)).toBe(431_83);
      expect(report.series.reduce((total, item) => total + item.salesCents, 0)).toBe(431_83);
    }

    const answer = await createStoreToolbox({ ...shop, advanced: true }).execute({
      id: '1',
      name: 'vendas_periodo',
      arguments: JSON.stringify({ inicio: DAY, fim: DAY }),
    });
    expect(answer.replace(/\u00a0/g, ' ')).toContain('11 pedidos, vendas R$ 431,83');

    const closing = await getStoreDayView(shop, DAY, NOW);
    expect(closing.summary.sales.totalCents).toBe(428_66);
    // Vendas − o que falta receber + pago no dia de um pedido da véspera + taxa de serviço.
    expect(sales.salesCents - sales.pendingCents + 15_90 + closing.summary.serviceFeeCents).toBe(
      closing.summary.sales.totalCents,
    );

    // A loja vizinha não entra em nenhuma conta, nem com o tenant trocado.
    expect(await getSalesOfDay(neighbour, shop.schedule, DAY)).toMatchObject({ salesCents: 77_77 });
    expect(
      await getSalesOfDay({ ...shop, tenantId: neighbour.tenantId }, shop.schedule, DAY),
    ).toMatchObject({ orderCount: 0, salesCents: 0 });
  });

  it('loja que vende sempre igual não mostra alta nem queda', async () => {
    const shop = await createStore();
    const rows: Prisma.OrderCreateManyInput[] = [];
    for (let day = 0; day < 75; day += 1) {
      const noon = at('12:00', '2026-10-14').getTime() + day * 86_400_000;
      // Sábado e domingo vendem mais: é onde a comparação por dia corrido errava.
      const weekday = new Date(noon).getUTCDay();
      const perHour = weekday === 0 || weekday === 6 ? 3 : 1;
      for (let hour = 0; hour < 13; hour += 1) {
        for (let copy = 0; copy < perHour; copy += 1) {
          rows.push(orderData(shop, 3000, new Date(noon + hour * 3_600_000 + copy * 60_000)));
        }
      }
    }
    // O banco confere, ao gravar, que todo pedido tem pagamento: os dois entram juntos.
    for (let first = 0; first < rows.length; first += 300) {
      const data = rows.slice(first, first + 300);
      await db.$transaction([
        db.order.createMany({ data }),
        db.payment.createMany({
          data: data.map((row) => ({
            orderId: row.id!,
            method: 'PIX' as const,
            status: 'PAID' as const,
            amount: row.total,
            paidAt: row.createdAt,
          })),
        }),
      ]);
    }

    for (const now of [at('15:30', '2026-12-27'), at('10:00', '2026-12-28'), NOW]) {
      for (const preset of ['TODAY', 'LAST_7_DAYS', 'LAST_30_DAYS'] as const) {
        if (preset === 'TODAY' && now.getTime() === at('10:00', '2026-12-28').getTime()) continue;
        const { summary, period } = await getPartialReports(shop, { preset }, {}, now);
        expect(summary.orderCount, period.label).toBeGreaterThan(0);
        expect(summary.comparisons.sales.direction, period.label).toBe('STABLE');
      }
    }
  });

  it('produtos com valor, adicionais pagos e combos pelo preço cobrado', async () => {
    const shop = await createStore();
    const category = await db.category.create({
      data: { tenantId: shop.tenantId, storeId: shop.storeId, name: 'Lanches' },
    });
    const product = await db.product.create({
      data: {
        tenantId: shop.tenantId,
        storeId: shop.storeId,
        categoryId: category.id,
        name: 'Pizza',
        basePrice: 3000,
      },
    });
    const size = await db.productOptionGroup.create({
      data: { productId: product.id, title: 'Tamanho', kind: 'SIZE' },
    });
    const option = (optionName: string, optionPrice: number, groupId: string = randomUUID()) => ({
      optionId: randomUUID(),
      optionName,
      optionPrice,
      groupId,
      groupName: 'Grupo',
    });
    const item = (position: number, unitPrice: number, quantity: number) => ({
      position,
      productId: product.id,
      productName: 'Pizza',
      unitPrice,
      quantity,
      itemTotal: unitPrice * quantity,
    });
    // Todo pedido nasce com o pagamento.
    const paymentOf = (row: ReturnType<typeof orderData>) => ({
      create: {
        method: 'PIX' as const,
        status: row.paymentStatus,
        amount: row.total,
        paidAt: row.paymentStatus === 'PAID' ? row.createdAt : null,
        cancelledAt: row.paymentStatus === 'CANCELLED' ? row.createdAt : null,
      },
    });
    // Duas pizzas grandes com bacon (30 + 10 + 5), um molho grátis, e outra só com bacon.
    const plain = orderData(shop, 125_00, at('13:00'));
    await db.order.create({
      data: {
        ...plain,
        payment: paymentOf(plain),
        items: {
          create: [
            {
              ...item(0, 45_00, 2),
              options: {
                create: [option('Grande', 1000, size.id), option('Bacon', 500), option('Molho', 0)],
              },
            },
            { ...item(1, 35_00, 1), options: { create: [option(' bacon ', 500)] } },
          ],
        },
      },
    });
    // Combo de 60,00 em itens que saiu por 50,00.
    const combo = orderData(shop, 50_00, at('14:00'), { subtotal: 60_00, discount: 10_00 });
    await db.order.create({ data: { ...combo, payment: paymentOf(combo) } });
    const group = await db.orderOfferGroup.create({
      data: {
        tenantId: shop.tenantId,
        storeId: shop.storeId,
        orderId: combo.id,
        offerType: 'COMBO',
        sourceOfferIdSnapshot: 'combo-1',
        sourceOfferVersion: 1,
        nameSnapshot: 'Combo Casal',
        quantity: 1,
        regularBaseAmount: 60_00,
        offerBaseAmount: 50_00,
        discountAmount: 10_00,
      },
    });
    await db.orderItem.create({
      data: {
        ...item(0, 30_00, 2),
        orderId: combo.id,
        offerGroupId: group.id,
        offerComponentPosition: 0,
      },
    });
    // Cancelado não conta em nenhuma das listas.
    const cancelled = orderData(shop, 35_00, at('15:00'), {
      status: 'CANCELLED',
      paymentStatus: 'CANCELLED',
    });
    await db.order.create({
      data: {
        ...cancelled,
        payment: paymentOf(cancelled),
        items: { create: { ...item(0, 35_00, 1), options: { create: [option('Bacon', 500)] } } },
      },
    });

    const { products, summary } = await getPartialReports(
      shop,
      { preset: 'TODAY' },
      { products: true, productDetails: true },
      NOW,
    );
    expect(summary.salesCents).toBe(175_00);
    expect(products.top).toEqual([
      { productId: product.id, name: 'Pizza', quantity: 5, salesCents: 185_00 },
    ]);
    expect(products.addOns).toEqual([
      { name: expect.stringMatching(/bacon/i), quantity: 3, salesCents: 15_00 },
    ]);
    expect(products.combos).toEqual([{ name: 'Combo Casal', quantity: 1, salesCents: 50_00 }]);

    const answer = await createStoreToolbox({ ...shop, advanced: true }).execute({
      id: '1',
      name: 'vendas_produto',
      arguments: JSON.stringify({ produto: 'Pizza', inicio: DAY, fim: DAY }),
    });
    // A IA responde o mesmo valor que a tela.
    expect(JSON.stringify(answer)).toMatch(/5 vendidos em 2 pedidos, R\$.{1,8}185,00/);
  });

  it('loja nova não ganha alta falsa por comparar com dias sem loja', async () => {
    const shop = await createStore();
    for (const date of ['2026-12-23', '2026-12-24', '2026-12-25']) {
      await order(shop, 3000, at('13:00', date));
    }
    const report = await getPartialReports(
      shop,
      { preset: 'LAST_7_DAYS' },
      { products: true, hours: true },
      NOW,
    );
    expect(report.summary.salesCents).toBe(90_00);
    expect(report.summary.comparisons.sales.direction).toBe('NO_BASE');
    expect(report.products.movements).toEqual([]);
    expect(report.hours.strongestWeekday).toBeNull();
  });
});
