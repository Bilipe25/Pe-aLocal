// @vitest-environment node
import { randomUUID } from 'node:crypto';

import type { Prisma } from '@prisma/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { resolveTestDatabaseUrl } from '../support/local-database';

// Os avisos ligados aos eventos, contra um Postgres de verdade. Só roda com
// TEAM_TEST_DATABASE_URL apontando para um banco local descartável.
const databaseUrl = resolveTestDatabaseUrl(process.env.TEAM_TEST_DATABASE_URL);

vi.mock('@/server/database/client', async () => {
  const { PrismaPg } = await import('@prisma/adapter-pg');
  const { PrismaClient } = await import('@prisma/client');
  let client: InstanceType<typeof PrismaClient> | undefined;
  return {
    getDb: () =>
      (client ??= new PrismaClient({
        adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL, max: 5 }),
      })),
  };
});
const pusher = vi.hoisted(() => ({ triggerNotificationsChanged: vi.fn() }));
vi.mock('@/lib/pusher/server', () => pusher);
vi.mock('@opennextjs/cloudflare', () => ({
  getCloudflareContext: () => {
    throw new Error('sem contexto');
  },
}));

const MINUTE = 60_000;
const ago = (minutes: number, from = Date.now()) => new Date(from - minutes * MINUTE);

describe.skipIf(!databaseUrl)('avisos ligados aos eventos', { timeout: 30_000 }, async () => {
  vi.stubEnv('DATABASE_URL', databaseUrl ?? '');
  if (!databaseUrl) return;
  const { getDb } = await import('@/server/database/client');
  const { syncOrderNotifications } =
    await import('@/server/services/store-notification-sync.service');
  const sources = await import('@/server/services/store-notification-sources.service');
  const sweep = await import('@/server/services/store-notification-sweep.service');
  const { dispatchCommittedOrderEvents } =
    await import('@/server/services/order-event-dispatch.service');
  const { submitOrderReview, confirmDashboardReviewReply } =
    await import('@/server/services/order-review.service');
  const { recordPaymentProviderAlert } =
    await import('@/server/services/payment-provider-alert.service');
  const { findPendingReviews, refreshOrdersNotices, syncOrdersNotice } =
    await import('@/server/services/store-pendings.service');
  const db = getDb();

  let scope: { tenantId: string; storeId: string };
  let slug: string;
  let number = 0;

  beforeEach(async () => {
    vi.stubEnv('STORE_NOTIFICATIONS_ENABLED', 'true');
    pusher.triggerNotificationsChanged.mockReset();
    slug = `loja-${randomUUID()}`;
    const tenant = await db.tenant.create({ data: { name: 'Loja', status: 'ACTIVE' } });
    const store = await db.store.create({ data: { tenantId: tenant.id, name: 'Loja', slug } });
    scope = { tenantId: tenant.id, storeId: store.id };
  });
  afterEach(() => vi.stubEnv('STORE_NOTIFICATIONS_ENABLED', 'false'));

  function createOrder(data: Partial<Prisma.OrderUncheckedCreateInput> = {}) {
    number += 1;
    return db.order.create({
      data: {
        ...scope,
        orderNumber: number,
        customerName: 'Ana Souza',
        customerPhone: '85999990000',
        modality: 'DELIVERY',
        origin: 'STOREFRONT',
        subtotal: 4990,
        total: 4990,
        paymentMethod: 'PIX',
        idempotencyKey: randomUUID(),
        payment: { create: { method: 'PIX', status: 'PENDING', amount: 4990 } },
        ...data,
      },
    });
  }
  const createUser = (name: string) =>
    db.user.create({
      data: { id: randomUUID(), name, email: `${randomUUID()}@exemplo.test` },
    });
  const notices = (kind?: string) =>
    db.storeNotification.findMany({
      where: { ...scope, ...(kind ? { kind } : {}) },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
  const open = async () =>
    (await notices())
      .filter((row) => !row.resolvedAt)
      .map((row) => row.kind)
      .sort();

  it('pedido novo gera um aviso só, mesmo com eventos repetidos e ao mesmo tempo', async () => {
    const order = await createOrder();
    await Promise.all([1, 2, 3, 4].map(() => syncOrderNotifications(db, [order.id])));
    await syncOrderNotifications(db, [order.id]);
    const rows = await notices();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      kind: 'NEW_ORDER',
      refId: order.id,
      title: `Pedido novo #${order.orderNumber}`,
      data: { orderNumber: order.orderNumber, firstName: 'Ana', totalCents: 4990 },
    });
    expect(rows[0]!.body).toMatch(/^Ana · R\$\s49,90 · Entrega$/);
  });

  it.each(['CONFIRMED', 'CANCELLED'] as const)('%s encerra o aviso', async (status) => {
    const order = await createOrder({ statusChangedAt: ago(6) });
    await syncOrderNotifications(db, [order.id]);
    expect(await open()).toEqual(['NEW_ORDER', 'ORDER_LATE']);
    await db.order.update({ where: { id: order.id }, data: { status } });
    await syncOrderNotifications(db, [order.id]);
    expect(await open()).toEqual([]);
  });

  it('venda do balcão e pedido aguardando o Pix automático não avisam', async () => {
    const pos = await createOrder({ origin: 'POS' });
    const waiting = await createOrder({ status: 'AWAITING_PAYMENT' });
    await syncOrderNotifications(db, [pos.id, waiting.id]);
    expect(await notices()).toEqual([]);
  });

  it('esperando só depois de 4 minutos; agendado, só a partir de 1 hora antes', async () => {
    const now = new Date();
    const recent = await createOrder({ statusChangedAt: ago(3, now.getTime()) });
    const far = await createOrder({
      statusChangedAt: ago(300, now.getTime()),
      scheduledFor: ago(-120, now.getTime()),
    });
    const near = await createOrder({
      statusChangedAt: ago(300, now.getTime()),
      scheduledFor: ago(-50, now.getTime()),
    });
    await syncOrderNotifications(db, [recent.id, far.id, near.id], now);
    expect((await notices('ORDER_LATE')).map((row) => row.refId)).toEqual([near.id]);
    await syncOrderNotifications(db, [recent.id], new Date(now.getTime() + MINUTE));
    expect(await notices('ORDER_LATE')).toHaveLength(2);
  });

  it('Pix informado pede conferência, some ao confirmar e volta se informarem de novo', async () => {
    const order = await createOrder({ status: 'CONFIRMED' });
    const report = async (reportedAt: Date) => {
      await db.order.update({
        where: { id: order.id },
        data: {
          paymentStatus: 'CUSTOMER_REPORTED_PAID',
          payment: { update: { status: 'CUSTOMER_REPORTED_PAID', reportedAt } },
        },
      });
      await syncOrderNotifications(db, [order.id]);
    };
    await report(ago(10));
    expect(await open()).toEqual(['PIX_TO_CONFIRM']);
    await db.order.update({
      where: { id: order.id },
      data: {
        paymentStatus: 'PAID',
        payment: { update: { status: 'PAID', paidAt: new Date() } },
      },
    });
    await syncOrderNotifications(db, [order.id]);
    expect(await open()).toEqual([]);
    await report(ago(1));
    expect(await open()).toEqual(['PIX_TO_CONFIRM']);
    expect(await notices('PIX_TO_CONFIRM')).toHaveLength(2);
  });

  it('problema na entrega avisa; pedir de volta ou tentar de novo encerra', async () => {
    const order = await createOrder({ status: 'OUT_FOR_DELIVERY' });
    const courier = await createUser('Davi');
    const shift = await db.courierShift.create({
      data: { ...scope, userId: courier.id, openedBy: courier.id, initial: 0 },
    });
    await db.courierStop.create({
      data: { orderId: order.id, shiftId: shift.id, issue: 'Cliente ausente' },
    });
    await sweep.sweepOrders(db, new Date());
    expect(await notices()).toMatchObject([
      { kind: 'DELIVERY_ISSUE', body: 'Cliente ausente', resolvedAt: null },
    ]);
    const setIssue = (issue: string | null) =>
      db.courierStop.update({
        where: { orderId: order.id },
        data: { issue, assignedAt: new Date() },
      });
    await setIssue('Voltando para a loja');
    await sweep.sweepOrders(db, new Date());
    expect(await open()).toEqual([]);
    await setIssue(null);
    await syncOrderNotifications(db, [order.id]);
    await setIssue('Endereço não encontrado');
    await syncOrderNotifications(db, [order.id]);
    expect(await open()).toEqual(['DELIVERY_ISSUE']);
  });

  it('a varredura recolhe o que se perdeu e ignora pedido de antes de ligar', async () => {
    const lost = await createOrder({ statusChangedAt: ago(10) });
    await createOrder({ statusChangedAt: ago(3 * 24 * 60) });
    const accepted = await createOrder();
    await syncOrderNotifications(db, [accepted.id]);
    await db.order.update({ where: { id: accepted.id }, data: { status: 'CONFIRMED' } });
    await sweep.sweepOrders(db, new Date());
    const left = (await notices()).filter((row) => !row.resolvedAt);
    expect(new Set(left.map((row) => row.refId))).toEqual(new Set([lost.id]));
  });

  it('o aviso já existe quando o sinal chega às telas, e com a chave desligada nada é gravado', async () => {
    const event = async (orderId: string) =>
      db.orderOutboxEvent.create({
        data: {
          ...scope,
          orderId,
          eventType: 'ORDER_CREATED',
          aggregateVersion: 0,
          payload: {},
          occurredAt: new Date(),
        },
      });
    const order = await createOrder();
    const created = await event(order.id);
    let seen = 0;
    await dispatchCommittedOrderEvents({
      eventIds: [created.id],
      publishDirect: async () => {
        seen = (await notices()).length;
      },
    });
    expect(seen).toBe(1);

    vi.stubEnv('STORE_NOTIFICATIONS_ENABLED', 'false');
    const silent = await event((await createOrder()).id);
    await dispatchCommittedOrderEvents({ eventIds: [silent.id], publishDirect: async () => {} });
    expect(await notices()).toHaveLength(1);
  });

  it('avaliação: nota baixa ou comentário pede resposta, num aviso agrupado que acompanha o número', async () => {
    const low = await createOrder({ status: 'DELIVERED' });
    const high = await createOrder({ status: 'DELIVERED' });
    const plain = await createOrder({ status: 'DELIVERED' });
    const send = (publicToken: string, rating: number, comment: string | null) =>
      submitOrderReview({ publicToken, storeSlug: slug, rating, comment });
    await send(low.publicToken, 3, null);
    await send(high.publicToken, 5, 'Adorei');
    await send(plain.publicToken, 5, null);
    expect(await open()).toEqual(['REVIEW', 'REVIEWS_PENDING', 'REVIEW_LOW', 'REVIEW_LOW']);
    const grouped = async () => (await notices('REVIEWS_PENDING')).map((row) => row.title);
    expect(await grouped()).toEqual(['2 avaliações']);
    expect(pusher.triggerNotificationsChanged).toHaveBeenCalledTimes(3);
    expect(await findPendingReviews(db, scope)).toHaveLength(2);
    // Fora dos 30 dias, deixa de ser pendência.
    const later = new Date(Date.now() + 31 * 24 * 60 * MINUTE);
    expect(await findPendingReviews(db, scope, later)).toEqual([]);

    const user = await createUser('Dona');
    await confirmDashboardReviewReply({ ...scope, userId: user.id, orderId: low.id });
    expect(await grouped()).toEqual(['1 avaliação']);
    await confirmDashboardReviewReply({ ...scope, userId: user.id, orderId: high.id });
    expect(await open()).toEqual(['REVIEW']);
  });

  it('pedidos antigos: um aviso silencioso, que só volta a ficar não lido no dia seguinte', async () => {
    const DAY = 24 * 60;
    const first = await createOrder({ createdAt: ago(2 * DAY) });
    const second = await createOrder({ createdAt: ago(3 * DAY), status: 'PREPARING' });
    await createOrder({ createdAt: ago(DAY - 5) });
    await Promise.all([1, 2, 3].map(() => syncOrdersNotice(db, 'STALE_ORDERS', null)));
    const [notice, ...others] = await notices('STALE_ORDERS');
    expect(others).toEqual([]);
    expect(notice).toMatchObject({ title: '2 pedidos antigos', pushDueAt: null });

    const user = await createUser('Dona');
    const read = { notificationId: notice.id, userId: user.id };
    const reads = () => db.storeNotificationRead.count({ where: read });
    await db.storeNotificationRead.create({ data: read });
    // O número muda sem voltar a chamar quem já leu.
    await db.order.update({ where: { id: first.id }, data: { status: 'CANCELLED' } });
    expect(await refreshOrdersNotices(db, [first.id])).toEqual(new Set([scope.storeId]));
    expect((await notices('STALE_ORDERS'))[0].title).toBe('1 pedido antigo');
    expect(await reads()).toBe(1);
    await db.storeNotificationRead.updateMany({ where: read, data: { readAt: ago(DAY + 1) } });
    await syncOrdersNotice(db, 'STALE_ORDERS', [scope.storeId]);
    expect(await reads()).toBe(0);
    expect(await syncOrdersNotice(db, 'STALE_ORDERS', [scope.storeId])).toEqual(new Set());

    // Zerou, encerra. Se aparecer outro depois, é um aviso novo.
    await db.order.update({ where: { id: second.id }, data: { status: 'DELIVERED' } });
    await refreshOrdersNotices(db, [second.id]);
    expect(await open()).toEqual([]);
    await createOrder({ createdAt: ago(2 * DAY) });
    await syncOrdersNotice(db, 'STALE_ORDERS', [scope.storeId]);
    expect(await notices('STALE_ORDERS')).toHaveLength(2);
    expect(await open()).toEqual(['STALE_ORDERS']);
  });

  it('atrasados: um aviso silencioso pela previsão vencida, que encerra ao zerar', async () => {
    const late = (minutes: number, data = {}) =>
      createOrder({
        promisedFulfillmentMinAt: ago(minutes + 20),
        promisedFulfillmentMaxAt: ago(minutes),
        ...data,
      });
    const first = await late(5, { status: 'READY' });
    const second = await late(1);
    await late(-10); // Dentro da previsão.
    await createOrder({ statusChangedAt: ago(40) }); // Sem previsão gravada: nunca atrasa.
    await late(2 * 24 * 60, { createdAt: ago(2 * 24 * 60) }); // Já é antigo.
    await late(5, { status: 'DELIVERED' });
    await syncOrdersNotice(db, 'LATE_ORDERS', null);
    const [notice, ...others] = await notices('LATE_ORDERS');
    expect(others).toEqual([]);
    expect(notice).toMatchObject({ title: '2 pedidos atrasados', pushDueAt: null });

    await db.order.update({ where: { id: first.id }, data: { status: 'DELIVERED' } });
    await refreshOrdersNotices(db, [first.id]);
    expect((await notices('LATE_ORDERS'))[0].title).toBe('1 pedido atrasado');
    await db.order.update({ where: { id: second.id }, data: { status: 'CANCELLED' } });
    await refreshOrdersNotices(db, [second.id]);
    expect(await open()).toEqual([]);
  });

  it('fatura: um aviso que muda de fase, encerra ao avisar que pagou e volta se não acharem', async () => {
    const day = (value: string) => new Date(`${value}T00:00:00.000Z`);
    const at = (value: string) => new Date(`${value}T15:00:00.000Z`);
    const invoice = await db.storeInvoice.create({
      data: {
        ...scope,
        kind: 'MONTHLY',
        periodKey: '2027-01',
        amountCents: 9900,
        dueOn: day('2027-01-10'),
      },
    });
    const user = await createUser('Dona');
    const titles: string[] = [];
    for (const today of ['2027-01-03', '2027-01-04', '2027-01-07', '2027-01-10', '2027-01-11']) {
      await sources.syncBillingNotifications(db, scope, at(today));
      const [row, ...rest] = await notices('INVOICE');
      expect(rest).toEqual([]);
      titles.push(row!.title);
      if (today === '2027-01-03') {
        await db.storeNotificationRead.create({
          data: { notificationId: row!.id, userId: user.id },
        });
      }
      // Mesma fase no dia seguinte: quem leu continua com o aviso lido.
      if (today === '2027-01-04') expect(await db.storeNotificationRead.count()).not.toBe(0);
      if (today === '2027-01-07') {
        expect(await db.storeNotificationRead.count({ where: { notificationId: row!.id } })).toBe(
          0,
        );
      }
    }
    expect(titles).toEqual([
      'Sua fatura chegou',
      'Sua fatura chegou',
      'Sua fatura está perto de vencer',
      'Sua fatura vence hoje',
      'Sua fatura está atrasada',
    ]);

    await db.storeInvoice.update({
      where: { id: invoice.id },
      data: { status: 'IN_REVIEW', reportedAt: at('2027-01-11') },
    });
    await sources.syncBillingNotifications(db, scope, at('2027-01-11'));
    expect(await open()).toEqual([]);
    await db.storeInvoice.update({
      where: { id: invoice.id },
      data: { status: 'PENDING', extendedUntil: day('2027-01-13') },
    });
    await db.storeBillingEvent.create({
      data: { ...scope, invoiceId: invoice.id, type: 'PAYMENT_NOT_FOUND' },
    });
    await sources.syncBillingNotifications(db, scope, at('2027-01-11'));
    expect((await notices('INVOICE')).at(-1)).toMatchObject({
      title: 'Não encontramos seu pagamento',
      resolvedAt: null,
    });

    await db.storeInvoice.update({
      where: { id: invoice.id },
      data: {
        status: 'PAID',
        paidOn: day('2027-01-11'),
        confirmedAt: at('2027-01-11'),
        paymentMethod: 'PIX_MANUAL',
      },
    });
    await db.storeBillingEvent.create({
      data: {
        ...scope,
        invoiceId: invoice.id,
        type: 'PAYMENT_CONFIRMED',
        createdAt: at('2027-01-11'),
      },
    });
    await sources.syncBillingNotifications(db, scope, at('2027-01-11'));
    await sources.syncBillingNotifications(db, scope, at('2027-01-11'));
    expect(await open()).toEqual(['INVOICE_PAID']);
  });

  it('teste acabando avisa uma vez e encerra quando deixa de ser teste', async () => {
    await db.storeSubscription.create({
      data: {
        ...scope,
        planKey: 'ESSENTIAL',
        monthlyPriceCents: 9900,
        billingSituation: 'TRIAL',
        trialStartsOn: new Date('2026-12-27T00:00:00.000Z'),
        trialEndsOn: new Date('2027-01-10T00:00:00.000Z'),
        billingDay: 10,
        nextDueOn: new Date('2027-01-10T00:00:00.000Z'),
      },
    });
    const at = (day: number) => new Date(`2027-01-${String(day).padStart(2, '0')}T15:00:00.000Z`);
    await sources.syncBillingNotifications(db, scope, at(2));
    expect(await notices()).toEqual([]);
    await sources.syncBillingNotifications(db, scope, at(6));
    await sources.syncBillingNotifications(db, scope, at(8));
    expect(await notices('TRIAL_ENDING')).toHaveLength(1);
    await db.storeSubscription.update({
      where: { storeId: scope.storeId },
      data: { billingSituation: 'ACTIVE' },
    });
    await sources.syncBillingNotifications(db, scope, at(8));
    expect(await open()).toEqual([]);
  });

  it('convite aceito avisa em cada loja; trocar o PIN de quem já é da equipe não', async () => {
    const second = await db.store.create({
      data: { tenantId: scope.tenantId, name: 'Filial', slug: `filial-${randomUUID()}` },
    });
    const invite = async (name: string, memberSince: Date) => {
      const user = await createUser(name);
      const member = await db.tenantMember.create({
        data: {
          tenantId: scope.tenantId,
          userId: user.id,
          role: 'ATTENDANT',
          createdAt: memberSince,
        },
      });
      await db.teamInvite.create({
        data: {
          tenantId: scope.tenantId,
          memberId: member.id,
          name,
          role: 'ATTENDANT',
          tokenHash: randomUUID(),
          expiresAt: ago(-60),
          acceptedAt: new Date(),
        },
      });
    };
    await invite('Bia', new Date());
    await invite('Caio', ago(60 * 24 * 30));
    await sources.syncInviteNotifications(db, scope.tenantId);
    await sources.syncInviteNotifications(db, null);
    expect(await notices()).toMatchObject([
      { kind: 'INVITE_ACCEPTED', title: 'Bia entrou na equipe' },
    ]);
    expect(await db.storeNotification.count({ where: { storeId: second.id } })).toBe(1);
  });

  it('dia sem fechar: avisa o mais recente e encerra quando ele é fechado', async () => {
    await sources.syncClosingNotifications(db, scope, ['2027-01-09', '2027-01-08']);
    expect(await notices()).toMatchObject([
      { kind: 'DAY_NOT_CLOSED', refId: '2027-01-09', title: 'O dia 09/01 ficou sem fechar' },
    ]);
    await sources.syncClosingNotifications(db, scope, ['2027-01-10', '2027-01-09']);
    expect(await open()).toEqual(['DAY_NOT_CLOSED', 'DAY_NOT_CLOSED']);
    await sources.syncClosingNotifications(db, scope, []);
    expect(await open()).toEqual([]);
  });

  it('impressora parada: um aviso por parada, que só encerra quando ela volta', async () => {
    const now = new Date();
    await db.storeEntitlement.upsert({
      where: { storeId: scope.storeId },
      create: { ...scope, orderPrintingEnabled: true },
      update: { orderPrintingEnabled: true },
    });
    await db.storePrintSettings.create({
      data: {
        ...scope,
        autoPrintEnabled: true,
        autoPrintSince: ago(600),
        kitchenCopy: true,
        stationName: 'Caixa',
        stationSeenAt: ago(20),
        // Já avisada no celular: o sininho não depende disso.
        stationAlertedAt: ago(1),
      },
    });
    const order = await createOrder({ status: 'CONFIRMED', acceptedAt: ago(5) });
    await sweep.sweepPrinting(db, now);
    await sweep.sweepPrinting(db, now);
    expect(await notices()).toHaveLength(1);
    expect(await open()).toEqual(['PRINTING_STOPPED']);
    await db.order.update({ where: { id: order.id }, data: { status: 'DELIVERED' } });
    await sweep.sweepPrinting(db, now);
    expect(await open()).toEqual(['PRINTING_STOPPED']);
    await db.storePrintSettings.updateMany({ where: scope, data: { stationSeenAt: now } });
    await sweep.sweepPrinting(db, now);
    expect(await open()).toEqual([]);
  });

  it('pagamento online: encerra ao resolver e avisa de novo se o problema voltar', async () => {
    const order = await createOrder();
    const raise = () =>
      recordPaymentProviderAlert(
        { code: 'CHARGEBACK', priority: 'CRITICAL', ...scope, orderId: order.id },
        db,
      );
    const alert = await raise();
    await sweep.sweepPaymentAlerts(db, new Date());
    await raise();
    await sweep.sweepPaymentAlerts(db, new Date());
    expect(await notices()).toMatchObject([{ kind: 'PAYMENT_PROBLEM', refId: order.id }]);
    await db.paymentProviderAlert.update({
      where: { id: alert.id },
      data: { status: 'RESOLVED', resolvedAt: new Date() },
    });
    await sweep.sweepPaymentAlerts(db, new Date());
    expect(await open()).toEqual([]);
    await raise();
    await sweep.sweepPaymentAlerts(db, new Date());
    expect(await open()).toEqual(['PAYMENT_PROBLEM']);
  });

  it('adicionais que voltaram juntos viram um aviso; fim do "Mais tempo" também avisa', async () => {
    const until = ago(3);
    const category = await db.category.create({ data: { ...scope, name: 'Lanches' } });
    const product = await db.product.create({
      data: { ...scope, categoryId: category.id, name: 'Burger', basePrice: 1000 },
    });
    await db.productOptionGroup.create({
      data: {
        productId: product.id,
        title: 'Adicionais',
        options: {
          create: [
            { name: 'Bacon', unavailableUntil: until },
            { name: 'Queijo', unavailableUntil: until },
            { name: 'Ovo', unavailableUntil: ago(-60) },
          ],
        },
      },
    });
    await db.storeSettings.create({
      data: { storeId: scope.storeId, extraPrepMinutes: 15, extraPrepUntil: until },
    });
    const now = new Date();
    for (let turn = 0; turn < 2; turn += 1) {
      await sweep.sweepOptionsBack(db, now);
      await sweep.sweepExtraPrep(db, now);
    }
    expect(await notices()).toMatchObject([
      {
        kind: 'OPTION_BACK',
        title: '2 adicionais voltaram a ser vendidos',
        body: 'Bacon, Queijo.',
      },
      { kind: 'PREP_TIME_ENDED' },
    ]);
  });

  it('varredura completa sinaliza cada loja uma vez; repetida, não sinaliza nada', async () => {
    await createOrder({ statusChangedAt: ago(10) });
    const signal = vi.fn().mockResolvedValue(undefined);
    for (const minute of [2, 4, 9]) {
      const now = new Date();
      now.setUTCMinutes(minute);
      await sweep.runStoreNotificationSweep(db, signal, new Date(Math.max(+now, Date.now())));
    }
    expect(signal.mock.calls.filter(([storeId]) => storeId === scope.storeId)).toHaveLength(1);
  });
});
