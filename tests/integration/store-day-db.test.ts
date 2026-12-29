// @vitest-environment node
import { randomBytes, randomUUID } from 'node:crypto';

import type { PaymentMethodType, PaymentStatus, Prisma, TenantRole } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { resolveTestDatabaseUrl } from '../support/local-database';

// Fechamento do dia contra um Postgres de verdade. Só roda com
// TEAM_TEST_DATABASE_URL apontando para um banco local descartável.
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
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined, set: () => undefined }),
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: {
      getClaims: async () => ({ data: { claims: { sub: state.authUserId } }, error: null }),
    },
  }),
}));
vi.mock('@/lib/pusher/server', () => ({
  notifyCourierDeliveries: vi.fn(async () => undefined),
  notifyTeamAccessChanged: vi.fn(),
  triggerDiningRoomUpdated: vi.fn(async () => undefined),
  triggerOrderUpdated: vi.fn(async () => undefined),
  triggerPaymentUpdated: vi.fn(async () => undefined),
}));
vi.mock('@/server/services/order-event-dispatch.service', () => ({
  dispatchCommittedOrderEvents: async () => ({ notificationPending: false }),
}));
vi.mock('@/server/database/client', async () => {
  const { PrismaPg } = await import('@prisma/adapter-pg');
  const { PrismaClient } = await import('@prisma/client');
  let client: InstanceType<typeof PrismaClient> | undefined;
  return {
    getDb: () =>
      (client ??= new PrismaClient({
        adapter: new PrismaPg({
          connectionString: process.env.DATABASE_URL,
          max: 5,
        }),
      })),
  };
});

const TODAY = '2026-12-26';
/** Horário de Fortaleza no dia do exemplo, ou em outro. */
const at = (time: string, date = TODAY) => new Date(`${date}T${time}:00.000-03:00`);

describe.skipIf(!databaseUrl)('fechamento do dia no banco', { timeout: 30_000 }, async () => {
  vi.stubEnv('DATABASE_URL', databaseUrl ?? '');
  vi.stubEnv('DIRECT_URL', databaseUrl ?? '');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://exemplo.supabase.co');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_teste');
  vi.stubEnv('TEAM_PIN_SECRET', 'segredo-de-teste-com-mais-de-32-caracteres');
  if (!databaseUrl) return;

  const { getDb } = await import('@/server/database/client');
  const days = await import('@/server/services/store-day.service');
  const actions = await import('@/features/store-day/actions');
  const { runCourier } = await import('@/features/deliveries/actions');
  const { settleTableOrders } = await import('@/server/services/table-bill-core');
  const db = getDb();

  type Person = { id: string; authUserId: string; memberId: string };
  let tenantId: string;
  let storeId: string;
  let ze: Person;
  let orderNumber = 0;

  async function person(name: string, role: TenantRole, tenant = tenantId): Promise<Person> {
    const user = await db.user.create({
      data: {
        name,
        email: `${randomUUID()}@exemplo.com`,
        authUserId: randomUUID(),
        tenantMembers: { create: { tenantId: tenant, role } },
      },
      include: { tenantMembers: true },
    });
    return { id: user.id, authUserId: user.authUserId!, memberId: user.tenantMembers[0]!.id };
  }

  async function createShop(hours: [string, string] = ['17:00', '02:00'], enabled = true) {
    const tenant = await db.tenant.create({ data: { name: 'Burger do Zé', status: 'ACTIVE' } });
    const store = await db.store.create({
      data: {
        tenantId: tenant.id,
        name: 'Burger do Zé',
        slug: `s-${randomUUID()}`,
        status: 'OPEN',
        timeZone: 'America/Fortaleza',
        openingHours: {
          create: DAYS.map((dayOfWeek) => ({
            dayOfWeek,
            openTime: hours[0],
            closeTime: hours[1],
          })),
        },
      },
    });
    if (enabled) {
      await db.storeClosingSettings.create({
        data: {
          storeId: store.id,
          tenantId: tenant.id,
          enabled: true,
          enabledAt: at('12:00', '2026-12-24'),
        },
      });
    }
    return { tenantId: tenant.id, storeId: store.id };
  }

  const actor = (who = ze) => ({ tenantId, storeId, userId: who.id });

  async function order(
    amount: number,
    method: PaymentMethodType,
    options: {
      paidAt?: Date | null;
      createdAt?: Date;
      status?: PaymentStatus;
      data?: Partial<Prisma.OrderUncheckedCreateInput>;
      payment?: Partial<Prisma.PaymentUncheckedCreateWithoutOrderInput>;
    } = {},
  ) {
    const { paidAt = at('20:00') } = options;
    const status = options.status ?? (paidAt ? 'PAID' : 'PENDING');
    return db.order.create({
      data: {
        tenantId,
        storeId,
        idempotencyKey: randomUUID(),
        orderNumber: ++orderNumber,
        modality: 'PICKUP',
        status: 'DELIVERED',
        customerName: 'Marina Cliente',
        customerPhone: '5579999990000',
        subtotal: amount,
        total: amount,
        paymentMethod: method,
        paymentStatus: status,
        createdAt: options.createdAt ?? paidAt ?? at('20:00'),
        ...options.data,
        payment: {
          create: {
            method,
            status,
            amount,
            paidAt,
            ...(status === 'CUSTOMER_REPORTED_PAID' && { reportedAt: at('20:01') }),
            ...(status === 'CANCELLED' && { cancelledAt: at('20:10') }),
            ...(status === 'REFUNDED' && { refundReasonCode: 'OTHER' }),
            ...options.payment,
          },
        },
      },
    });
  }

  async function shift(
    who: Person,
    initial: number,
    deliveries: { cash: number; fee?: number }[],
    startedAt = at('18:05'),
  ) {
    const created = await db.courierShift.create({
      data: {
        tenantId,
        storeId,
        userId: who.id,
        initial,
        openedBy: ze.id,
        startedAt,
        requestedAt: at('22:30'),
      },
    });
    for (const { cash, fee } of deliveries) {
      const delivered = await order(cash, 'CASH', { data: { modality: 'DELIVERY' } });
      await db.courierReceipt.create({
        data: {
          orderId: delivered.id,
          shiftId: created.id,
          actor: who.id,
          original: 'CASH',
          method: 'CASH',
          total: cash,
          tendered: cash,
          returned: 0,
          cash,
          fee,
          createdAt: at('20:00'),
        },
      });
    }
    return created.id;
  }

  async function settle(shiftId: string, amount: number, when = at('22:40')) {
    const { initial, receipts } = await db.courierShift.findUniqueOrThrow({
      where: { id: shiftId },
      include: { receipts: true },
    });
    const expected = receipts.reduce((sum, receipt) => sum + receipt.cash, initial);
    await db.courierSettlement.create({
      data: {
        shiftId,
        actor: ze.id,
        expected,
        amount,
        note: amount === expected ? '' : 'Diferença',
        createdAt: when,
      },
    });
    await db.courierShift.update({ where: { id: shiftId }, data: { closedAt: when } });
  }

  const view = (now = at('23:00'), date?: string) => days.getStoreDayView(actor(), date, now);
  const opening = (amountCents: number, date = TODAY, now = at('17:02')) =>
    days.setOpeningFloat(actor(), { date, amountCents }, now);
  const move = (direction: 'IN' | 'OUT', amountCents: number, reason = 'Gás') =>
    days.registerCashMovement(
      actor(),
      { id: randomUUID(), direction, amountCents, reason },
      at('19:20'),
    );
  async function close(
    countedCents: number,
    options: { now?: Date; date?: string; who?: Person; stamp?: string } = {},
  ) {
    const { now = at('23:18'), date = TODAY } = options;
    const stamp = options.stamp ?? (await view(now, date)).stamp;
    return days.closeStoreDay(
      actor(options.who),
      { date, countedCents, stamp, acceptPending: true },
      now,
    );
  }

  /** O dia do pedido: 1.842,50, com Lucas e João na rua. */
  async function exampleDay() {
    const lucas = await person('Lucas', 'COURIER');
    const joao = await person('João', 'COURIER');
    await opening(200_00);
    await order(812_00, 'PIX');
    await order(486_10, 'CARD_IN_PERSON');
    await order(258_00, 'CASH');
    const shifts = {
      lucas: await shift(lucas, 100_00, [{ cash: 100_00 }, { cash: 86_40 }]),
      joao: await shift(joao, 50_00, [{ cash: 100_00 }]),
    };
    await move('OUT', 80_00);
    return shifts;
  }

  beforeEach(async () => {
    ({ tenantId, storeId } = await createShop());
    ze = await person('Zé', 'OWNER');
  });

  it('dia de exemplo: total, formas, gaveta antes e depois dos acertos e falta de 4,40', async () => {
    const { lucas, joao } = await exampleDay();
    const before = await view();
    expect(before.summary.sales).toEqual({
      totalCents: 1_842_50,
      forms: { PIX: 812_00, CARD: 486_10, CASH: 544_40 },
    });
    expect(before.summary.drawer.storeCashCents).toBe(258_00);
    expect(before.summary.drawer.expectedCents).toBe(228_00);
    expect(before.summary.withCouriersCents).toBe(436_40);
    expect(before.summary.pending.couriers).toBe(2);

    await settle(lucas, 286_40);
    await settle(joao, 150_00);
    const after = await view();
    expect(after.summary.drawer.expectedCents).toBe(664_40);
    expect(after.summary.sales.totalCents).toBe(1_842_50);
    expect(after.summary.pending.couriers).toBe(0);

    expect(await close(660_00)).toEqual({ status: 'CLOSED', date: TODAY });
    const closed = await days.getClosedDay(actor(), TODAY);
    expect(closed.check).toEqual({ kind: 'MISSING', cents: 4_40 });
    expect(closed.summary.sales.totalCents).toBe(1_842_50);
    expect(closed.closedByName).toBe('Zé');
    expect(closed.corrected).toBeNull();
    // O próximo dia sugere o que ficou na gaveta.
    expect((await view(at('23:30'))).suggestedOpeningCents).toBe(660_00);
  });

  it('desconto, cancelado, devolução e Pix sem confirmação ficam onde devem', async () => {
    await opening(0);
    await order(45_00, 'PIX', { data: { subtotal: 50_00, discount: 5_00 } });
    await order(30_00, 'CASH', {
      paidAt: null,
      status: 'CANCELLED',
      data: { status: 'CANCELLED', cancelledAt: at('20:10') },
    });
    await order(20_00, 'CASH', {
      status: 'REFUNDED',
      payment: { refundedAt: at('21:00'), refundAmount: 20_00, refundMethod: 'CASH' },
    });
    await order(61_00, 'PIX', { paidAt: null, status: 'CUSTOMER_REPORTED_PAID' });
    const { summary } = await view();
    expect(summary.sales.totalCents).toBe(45_00);
    expect(summary.discountCents).toBe(5_00);
    expect(summary.cancelled).toEqual({ count: 1, cents: 30_00 });
    expect(summary.refunded).toEqual({ count: 1, cents: 20_00 });
    expect(summary.pending).toMatchObject({ pixCount: 1, pixCents: 61_00 });
    // Entrou e saiu: a gaveta volta a zero.
    expect(summary.drawer).toMatchObject({ storeCashCents: 20_00, refundCents: 20_00 });
    expect(summary.drawer.expectedCents).toBe(0);
    expect(summary.orderCount).toBe(1);
  });

  it('venda no cartão devolvida em dinheiro sai do caixa e do total', async () => {
    await opening(100_00);
    await order(40_00, 'CARD_IN_PERSON', {
      status: 'REFUNDED',
      payment: { refundedAt: at('21:00'), refundAmount: 40_00, refundMethod: 'CASH' },
    });
    const { summary } = await view();
    expect(summary.sales.totalCents).toBe(0);
    expect(summary.drawer.expectedCents).toBe(60_00);
  });

  it('conta dividida em duas formas soma uma vez, com a taxa de serviço', async () => {
    const table = await db.storeDiningTable.create({
      data: {
        tenantId,
        storeId,
        label: 'Mesa 4',
        labelNormalized: 'mesa 4',
        publicToken: randomBytes(32).toString('base64url'),
      },
    });
    const session = await db.diningTableSession.create({
      data: {
        tenantId,
        storeId,
        diningTableId: table.id,
        publicToken: randomBytes(32).toString('base64url'),
        openedAt: at('19:00'),
        splitCount: 2,
      },
    });
    const meal = await order(100_00, 'PIX', {
      paidAt: null,
      data: {
        modality: 'DINE_IN',
        origin: 'POS',
        diningTableId: table.id,
        diningTableSessionId: session.id,
        diningTableLabelSnapshot: 'Mesa 4',
      },
    });
    const part = (personNumber: number, method: PaymentMethodType, amountCents: number) =>
      db.diningSessionPayment.create({
        data: {
          tenantId,
          storeId,
          diningTableSessionId: session.id,
          personNumber,
          method,
          amountCents,
          status: 'CONFIRMED',
          idempotencyKey: randomUUID(),
          createdById: ze.id,
          confirmedById: ze.id,
          confirmedAt: at('21:00'),
        },
      });
    await part(1, 'PIX', 60_00);
    // Conta aberta: só a parte paga conta, e a mesa aparece como pendência.
    const partial = await view();
    expect(partial.summary.sales.forms).toEqual({ PIX: 60_00, CARD: 0, CASH: 0 });
    expect(partial.summary.pending).toMatchObject({ tables: 1, orders: 0, pixCount: 0 });

    await part(2, 'CASH', 50_00);
    await db.$transaction((tx) =>
      settleTableOrders(
        tx,
        {
          tenantId,
          storeId,
          userId: ze.id,
          userName: 'Zé',
        },
        session.id,
      ),
    );
    await db.payment.update({ where: { orderId: meal.id }, data: { paidAt: at('21:01') } });
    await db.diningTableSession.update({
      where: { id: session.id },
      data: { status: 'CLOSED', closedAt: at('21:01'), serviceFeeCents: 10_00 },
    });
    const { summary } = await view();
    expect(summary.sales).toEqual({
      totalCents: 110_00,
      forms: { PIX: 60_00, CARD: 0, CASH: 50_00 },
    });
    expect(summary.serviceFeeCents).toBe(10_00);
    expect(summary.orderCount).toBe(1);
  });

  it('Pix confirmado antes de fechar entra; confirmado depois vira ajuste daquele dia', async () => {
    await opening(0);
    const early = await order(10_00, 'PIX', { paidAt: null, status: 'CUSTOMER_REPORTED_PAID' });
    const late = await order(61_00, 'PIX', { paidAt: null, status: 'CUSTOMER_REPORTED_PAID' });
    const confirm = (id: string, when: Date) =>
      db.order.update({
        where: { id },
        data: {
          paymentStatus: 'PAID',
          payment: { update: { status: 'PAID', paidAt: when, confirmedBy: ze.id } },
        },
      });
    await confirm(early.id, at('22:00'));
    expect((await view()).summary.sales.totalCents).toBe(10_00);
    await close(0);
    await confirm(late.id, at('23:40'));

    const closed = await days.getClosedDay(actor(), TODAY);
    expect(closed.summary.sales.totalCents).toBe(10_00);
    expect(closed.adjustments).toMatchObject([
      { target: 'PIX', amountCents: 61_00, automatic: true, byName: 'Zé' },
    ]);
    expect(closed.corrected?.sales.totalCents).toBe(71_00);
    // E não entra de novo no dia seguinte.
    expect((await view(at('23:50'))).summary.sales.totalCents).toBe(0);
  });

  it('devolução depois de fechar: ajuste no dia da venda e saída no caixa do dia novo', async () => {
    await opening(0);
    const sale = await order(30_00, 'CASH');
    await close(30_00);
    await db.order.update({
      where: { id: sale.id },
      data: {
        paymentStatus: 'REFUNDED',
        payment: {
          update: {
            status: 'REFUNDED',
            refundedAt: at('18:00', '2026-12-27'),
            refundedBy: ze.id,
            refundReasonCode: 'OTHER',
            refundAmount: 30_00,
            refundMethod: 'CASH',
          },
        },
      },
    });
    const closed = await days.getClosedDay(actor(), TODAY);
    expect(closed.summary.sales.totalCents).toBe(30_00);
    expect(closed.corrected?.sales.totalCents).toBe(0);
    const { summary } = await view(at('19:00', '2026-12-27'));
    expect(summary.date).toBe('2026-12-27');
    expect(summary.sales.totalCents).toBe(0);
    expect(summary.drawer.refundCents).toBe(30_00);
  });

  it('entregador entrega a menos: a falta fica no acerto, e o pagamento dele é retirada', async () => {
    const lucas = await person('Lucas', 'COURIER');
    await opening(200_00);
    const shiftId = await shift(lucas, 100_00, [{ cash: 86_40, fee: 5_00 }]);
    await settle(shiftId, 180_00);
    const id = randomUUID();
    await days.payCourierFromDrawer(actor(), { id, shiftId }, at('22:41'));
    // Repetir o mesmo pedido não paga de novo; outro pedido é recusado.
    await days.payCourierFromDrawer(actor(), { id, shiftId }, at('22:41'));
    await expect(
      days.payCourierFromDrawer(actor(), { id: randomUUID(), shiftId }, at('22:42')),
    ).rejects.toThrow('já foi pago');

    const { summary } = await view();
    expect(summary.sales.totalCents).toBe(86_40);
    // 200 − 100 + 180 − 5: a falta de 6,40 do Lucas não reaparece ao contar.
    expect(summary.drawer.expectedCents).toBe(275_00);
    expect(summary.couriers).toMatchObject([
      { name: 'Lucas', returnedCents: 180_00, earnedCents: 5_00, paidFromDrawer: true },
    ]);
    await close(275_00);
    expect((await days.getClosedDay(actor(), TODAY)).check.kind).toBe('EXACT');
  });

  it('venda da 1h é do dia que abriu antes, e o horário partido não cria outro dia', async () => {
    await opening(0);
    await order(10_00, 'CASH', { paidAt: at('01:00', '2026-12-27') });
    const night = await view(at('01:30', '2026-12-27'));
    expect(night.summary.date).toBe(TODAY);
    expect(night.summary.sales.totalCents).toBe(10_00);
    // Fechar depois da meia-noite ainda fecha o dia certo.
    expect(await close(10_00, { now: at('02:10', '2026-12-27') })).toMatchObject({
      status: 'CLOSED',
      date: TODAY,
    });

    ({ tenantId, storeId } = await createShop(['11:00', '23:00']));
    ze = await person('Zé', 'OWNER');
    // Almoço, pausa e jantar.
    await order(20_00, 'PIX', { paidAt: at('12:00') });
    await order(30_00, 'PIX', { paidAt: at('20:00') });
    expect((await view(at('16:00'))).summary.date).toBe(TODAY);
    expect((await view(at('21:00'))).summary.sales.totalCents).toBe(50_00);
  });

  it('dia esquecido fica não fechado, o novo é separado e ele pode ser fechado depois', async () => {
    const yesterday = '2026-12-25';
    await opening(50_00, yesterday, at('17:05', yesterday));
    await order(25_00, 'CASH', { paidAt: at('20:00', yesterday) });
    await order(10_00, 'PIX', { paidAt: at('18:00') });

    const today = await view(at('19:00'));
    expect(today.forgotten).toEqual([yesterday]);
    expect(today.summary.sales.totalCents).toBe(10_00);
    expect(await days.getStoreDayNotice(actor(), at('19:00'))).toMatchObject({
      forgotten: [yesterday],
      needsOpening: true,
    });

    const late = await view(at('19:00'), yesterday);
    expect(late).toMatchObject({ kind: 'PAST', summary: { drawer: { expectedCents: 75_00 } } });
    await close(75_00, { date: yesterday, now: at('19:10') });
    const after = await view(at('19:15'));
    expect(after.forgotten).toEqual([]);
    expect(after.summary.sales.totalCents).toBe(10_00);
    expect(after.suggestedOpeningCents).toBe(75_00);
    expect(await days.listStoreDays(actor(), at('19:15'))).toMatchObject([
      { date: TODAY, status: 'OPEN' },
      { date: yesterday, status: 'CLOSED', totalCents: 25_00, check: { kind: 'EXACT' } },
    ]);
  });

  it('não aponta dias de antes de ligar nem dias sem movimento', async () => {
    await order(25_00, 'CASH', { paidAt: at('20:00', '2026-12-23') });
    expect((await view()).forgotten).toEqual([]);
    await expect(view(at('23:00'), '2026-12-23')).rejects.toThrow();
  });

  it('venda durante a contagem: nada é gravado e os números voltam atualizados', async () => {
    await opening(0);
    await order(10_00, 'CASH');
    const { stamp } = await view();
    await order(7_00, 'CASH', { paidAt: at('23:10') });
    const result = await close(10_00, { stamp });
    expect(result).toMatchObject({
      status: 'CHANGED',
      view: { summary: { sales: { totalCents: 17_00 } } },
    });
    expect(await days.isDayClosed(actor(), TODAY)).toBe(false);
    expect(await close(17_00)).toMatchObject({ status: 'CLOSED' });
  });

  it('venda depois de fechar entra no próximo dia, e as linhas nunca se repetem', async () => {
    await opening(0);
    await order(10_00, 'CASH');
    await close(10_00);
    await order(8_00, 'CASH', { paidAt: at('23:30') });
    // Paga segundos antes de fechar, mas gravada só depois.
    await order(3_00, 'CASH', { paidAt: at('23:17') });
    const next = await view(at('23:40'));
    expect(next).toMatchObject({
      kind: 'NEXT',
      summary: { date: '2026-12-27', sales: { totalCents: 11_00 } },
    });
    await expect(close(11_00, { date: '2026-12-27', now: at('23:45') })).rejects.toThrow('amanhã');
    // No dia seguinte ela continua lá, junto das vendas novas.
    await order(5_00, 'PIX', { paidAt: at('19:00', '2026-12-27') });
    expect((await view(at('20:00', '2026-12-27'))).summary.sales.totalCents).toBe(16_00);
  });

  it('duas pessoas fechando juntas: um fechamento, e a outra sabe quem fechou', async () => {
    const lia = await person('Lia', 'MANAGER');
    await opening(0);
    await order(10_00, 'CASH');
    const { stamp } = await view(at('23:18'));
    const results = await Promise.all([
      close(10_00, { stamp }),
      close(9_00, { stamp, who: lia }),
      close(10_00, { stamp }),
    ]);
    expect(results.filter((result) => result.status === 'CLOSED')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'ALREADY_CLOSED')).toHaveLength(2);
    expect(await db.storeDay.count({ where: { storeId, closedAt: { not: null } } })).toBe(1);
    expect(await db.storeDayLine.count({ where: { storeId } })).toBe(1);
  });

  it('dia sem venda e loja sem entregador fecham do mesmo jeito', async () => {
    const empty = await view();
    expect(empty).toMatchObject({ usesCouriers: false, usesTables: false });
    expect(empty.summary).toMatchObject({ orderCount: 0, averageCents: 0, openingCents: null });
    await expect(close(0)).rejects.toThrow('troco');
    await opening(0);
    expect(await close(0)).toMatchObject({ status: 'CLOSED' });
    expect((await days.getClosedDay(actor(), TODAY)).check.kind).toBe('EXACT');
  });

  it('pendência só fecha com a confirmação e fica no resumo', async () => {
    await opening(0);
    await order(15_00, 'CASH', { paidAt: null, data: { status: 'PREPARING' } });
    // Agendado para outro dia não prende o fechamento.
    await order(15_00, 'CASH', {
      paidAt: null,
      data: { status: 'CONFIRMED', scheduledFor: at('19:00', '2026-12-28') },
    });
    const { stamp, summary } = await view(at('23:18'));
    expect(summary.pending.orders).toBe(1);
    await expect(
      days.closeStoreDay(
        actor(),
        { date: TODAY, countedCents: 0, stamp, acceptPending: false },
        at('23:18'),
      ),
    ).rejects.toThrow('pendências');
    await close(0);
    expect((await days.getClosedDay(actor(), TODAY)).summary.pending.orders).toBe(1);
  });

  it('retirada repetida lança uma vez; desfazer lança o inverso; fechado não aceita mais', async () => {
    await opening(100_00);
    const id = randomUUID();
    const input = { id, direction: 'OUT' as const, amountCents: 30_00, reason: 'Gelo' };
    await days.registerCashMovement(actor(), input, at('19:00'));
    await days.registerCashMovement(actor(), input, at('19:00'));
    expect((await view()).summary.drawer.expectedCents).toBe(70_00);
    await days.undoCashMovement(actor(), { id: randomUUID(), movementId: id }, at('19:05'));
    await expect(
      days.undoCashMovement(actor(), { id: randomUUID(), movementId: id }, at('19:06')),
    ).rejects.toThrow('já foi desfeito');
    const { summary } = await view();
    expect(summary.drawer.expectedCents).toBe(100_00);
    expect(summary.movements).toHaveLength(2);
    await close(100_00);
    await expect(opening(1_00)).rejects.toThrow('já foi fechado');
    await expect(
      days.registerCashMovement(actor(), { ...input, id: randomUUID(), date: TODAY }, at('23:30')),
    ).rejects.toThrow('já foi fechado');
  });

  it('o fechamento gravado não muda nem apagando no banco; ajuste mostra os dois valores', async () => {
    await opening(0);
    await order(10_00, 'CASH');
    await close(9_00);
    const day = await db.storeDay.findFirstOrThrow({ where: { storeId, date: TODAY } });
    await expect(
      db.storeDay.update({ where: { id: day.id }, data: { countedCents: 10_00 } }),
    ).rejects.toThrow();
    await expect(db.storeDay.delete({ where: { id: day.id } })).rejects.toThrow();
    await expect(db.storeDayLine.deleteMany({ where: { dayId: day.id } })).rejects.toThrow();

    await days.addDayAdjustment(
      actor(),
      {
        id: randomUUID(),
        date: TODAY,
        target: 'COUNTED',
        amountCents: 1_00,
        reason: 'Moedas esquecidas',
      },
      at('23:50'),
    );
    const closed = await days.getClosedDay(actor(), TODAY);
    expect(closed.check).toEqual({ kind: 'MISSING', cents: 1_00 });
    expect(closed.corrected?.check.kind).toBe('EXACT');
    expect(closed.adjustments).toMatchObject([{ reason: 'Moedas esquecidas', byName: 'Zé' }]);
  });

  describe('pelas ações, com permissão e loja conferidas no servidor', () => {
    const as = (who: Person) => {
      state.authUserId = who.authUserId;
    };
    const movement = (extra = {}) => ({
      storeId,
      id: randomUUID(),
      direction: 'OUT',
      amountCents: 10_00,
      reason: 'Gelo',
      ...extra,
    });

    beforeEach(() => as(ze));

    it.each([
      ['OWNER', true, true],
      ['MANAGER', true, true],
      ['ATTENDANT', false, true],
      ['WAITER', false, false],
      ['KITCHEN', false, false],
      ['COURIER', false, false],
    ] as const)('%s: vê e fecha %s, lança retirada %s', async (role, closes, moves) => {
      as(await person('Pessoa', role));
      const seen = await actions.getStoreDayAction({ storeId });
      expect(seen.success).toBe(closes);
      const attempt = await actions.closeStoreDayAction({
        storeId,
        date: TODAY,
        countedCents: 0,
        stamp: 'x',
        acceptPending: true,
      });
      if (!closes) expect(attempt).toMatchObject({ success: false });
      const result = await actions.registerCashMovementAction(movement());
      expect(result.success).toBe(moves);
      // Nem o valor do caixa nem o total vendido voltam para quem lança.
      if (moves) expect(result).toEqual({ success: true, data: undefined });
    });

    it('atendente com Relatórios ligado continua sem ver; sem PDV, não lança', async () => {
      const bia = await person('Bia', 'ATTENDANT');
      await db.tenantMember.update({
        where: { id: bia.memberId },
        data: { canViewReports: true, canUsePos: false },
      });
      as(bia);
      expect((await actions.getStoreDayAction({ storeId })).success).toBe(false);
      expect((await actions.registerCashMovementAction(movement())).success).toBe(false);
    });

    it('não alcança outra loja, nem com o endereço certo', async () => {
      const other = await createShop();
      expect((await actions.getStoreDayAction({ storeId: other.storeId })).success).toBe(false);
      expect(
        (await actions.registerCashMovementAction(movement({ storeId: other.storeId }))).success,
      ).toBe(false);
      await expect(
        days.getStoreDayView({ tenantId, storeId: other.storeId }, undefined, at('23:00')),
      ).rejects.toThrow();
      expect(await db.storeCashMovement.count({ where: { storeId: other.storeId } })).toBe(0);
    });

    it('com a chave desligada nada responde nem grava', async () => {
      await db.storeClosingSettings.update({ where: { storeId }, data: { enabled: false } });
      expect(await days.isDayClosingEnabled(actor())).toBe(false);
      expect(await days.getStoreDayNotice(actor())).toBeNull();
      expect((await actions.getStoreDayAction({ storeId })).success).toBe(false);
      expect((await actions.registerCashMovementAction(movement())).success).toBe(false);
      expect(await db.storeDay.count({ where: { storeId } })).toBe(0);
    });

    it('gerente acerta com o entregador e paga do caixa num passo só', async () => {
      const lucas = await person('Lucas', 'COURIER');
      await db.courierProgram.create({
        data: { storeId, tenantId, enabled: true, fee: 5_00 },
      });
      const shiftId = await shift(lucas, 20_00, [{ cash: 30_00, fee: 5_00 }]);
      await db.courierShift.update({ where: { id: shiftId }, data: { requestedAt: null } });
      as(await person('Lia', 'MANAGER'));
      const body = {
        kind: 'settle' as const,
        shiftId,
        amount: 50_00,
        note: '',
        payFromDrawer: true,
      };
      // Uma entrega entrou depois que a tela carregou.
      expect(
        await runCourier({ storeId, id: randomUUID(), body: { ...body, expected: 45_00 } }),
      ).toMatchObject({ success: false, error: { message: expect.stringContaining('mudaram') } });

      const id = randomUUID();
      const request = { storeId, id, body: { ...body, expected: 50_00 } };
      expect(await runCourier(request)).toMatchObject({ success: true });
      expect(await runCourier(request)).toMatchObject({ success: true });
      const done = await days.getCourierShift(actor(), shiftId);
      expect(done).toMatchObject({
        status: 'SETTLED',
        returnedCents: 50_00,
        earnedCents: 5_00,
        paidFromDrawer: true,
      });
      expect(await db.storeCashMovement.findMany({ where: { storeId } })).toMatchObject([
        { direction: 'OUT', amountCents: 5_00, reason: 'Pagamento de Lucas', shiftId },
      ]);
    });
  });
});
