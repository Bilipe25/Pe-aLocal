// @vitest-environment node
import { randomUUID } from 'node:crypto';

import type { TenantRole } from '@prisma/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { resolveTestDatabaseUrl } from '../support/local-database';

// Avisos no celular contra um Postgres de verdade, sem enviar nada: o envio é falso.
// Só roda com TEAM_TEST_DATABASE_URL apontando para um banco local descartável.
const databaseUrl = resolveTestDatabaseUrl(process.env.TEAM_TEST_DATABASE_URL);
const mocks = vi.hoisted(() => ({ send: vi.fn(), availability: vi.fn() }));

vi.mock('@/server/services/web-push-sender', async (original) => ({
  ...(await original<object>()),
  sendWebPushNotification: mocks.send,
}));
vi.mock('@/server/services/store-availability.service', () => ({
  getEffectiveStoreAvailabilityForTenant: mocks.availability,
}));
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

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const config = { subject: 'mailto:teste@exemplo.test', publicKey: 'a', privateKey: 'b' };

describe.skipIf(!databaseUrl)('avisos no celular', { timeout: 30_000 }, async () => {
  vi.stubEnv('DATABASE_URL', databaseUrl ?? '');
  vi.stubEnv('STORE_NOTIFICATIONS_ENABLED', 'true');
  if (!databaseUrl) return;
  const { getDb } = await import('@/server/database/client');
  const { runNotificationPushes } =
    await import('@/server/services/store-notification-push.service');
  const store = await import('@/server/services/store-notification.service');
  const { savePushPreference } = await import('@/server/services/notification-preferences.service');
  const { disableMemberPushDevices } =
    await import('@/server/services/web-push-revocation.service');
  const db = getDb();

  let scope: { tenantId: string; storeId: string };
  // Meio-dia em Brasília: dentro do horário de cobrança e novidades.
  let noon: Date;
  let number = 0;

  beforeEach(async () => {
    // O banco é do arquivo inteiro: cada teste envia só o que criou.
    await db.storeNotificationDelivery.deleteMany();
    await db.storeNotification.updateMany({ data: { pushDueAt: null } });
    mocks.send.mockReset().mockResolvedValue(undefined);
    mocks.availability.mockReset().mockResolvedValue({ state: 'OPEN' });
    const tenant = await db.tenant.create({ data: { name: 'Loja', status: 'ACTIVE' } });
    const created = await db.store.create({
      data: { tenantId: tenant.id, name: 'Loja', slug: `loja-${randomUUID()}` },
    });
    scope = { tenantId: tenant.id, storeId: created.id };
    noon = new Date();
    noon.setUTCHours(15, 0, 0, 0);
    vi.useFakeTimers({ toFake: ['Date'], now: noon });
  });
  afterEach(() => vi.useRealTimers());

  async function person(role: TenantRole = 'OWNER') {
    const user = await db.user.create({
      data: { id: randomUUID(), name: role, email: `${randomUUID()}@exemplo.test` },
    });
    await db.tenantMember.create({ data: { tenantId: scope.tenantId, userId: user.id, role } });
    return { tenantId: scope.tenantId, userId: user.id };
  }
  async function device(userId: string, storeId = scope.storeId, subscriptionId?: string) {
    const id =
      subscriptionId ??
      (
        await db.webPushSubscription.create({
          data: {
            endpoint: `https://push.exemplo.test/${randomUUID()}`,
            endpointHash: randomUUID().replaceAll('-', '').padEnd(64, '0'),
            p256dh: 'p',
            auth: 'a',
            origin: 'https://painel.exemplo.test',
          },
        })
      ).id;
    return db.storeStaffPushSubscription.create({
      data: { tenantId: scope.tenantId, storeId, userId, webPushSubscriptionId: id },
    });
  }
  async function order() {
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
      },
    });
  }
  type Input = Parameters<typeof store.publishStoreNotification>[1];
  async function publish(kind: Input['kind'], value: Partial<Input> = {}) {
    const key = randomUUID();
    await store.publishStoreNotification(scope, {
      kind,
      dedupeKey: key,
      title: `Título ${kind}`,
      body: 'Texto do aviso',
      ...value,
    } as Input);
    return db.storeNotification.findFirstOrThrow({ where: { ...scope, dedupeKey: key } });
  }
  const run = (minutes = 0) =>
    runNotificationPushes(db, config as never, new Date(noon.getTime() + minutes * MINUTE));
  const sent = () => mocks.send.mock.calls.map(([, message]) => message);
  const sentTitles = () => sent().map((message) => message.payload.notification.title);
  const deliveries = () =>
    db.storeNotificationDelivery.findMany({ orderBy: [{ createdAt: 'asc' }, { round: 'asc' }] });

  it('pedido sem abrir toca de novo em 1, 3 e 5 minutos e para no limite', async () => {
    await device((await person()).userId);
    const { id } = await order();
    await publish('NEW_ORDER', { refId: id, title: 'Pedido novo #7' });
    const counts: number[] = [];
    for (const minute of [0, 1, 2, 3, 4, 5, 6, 30]) {
      await run(minute);
      counts.push(sent().length);
    }
    expect(counts).toEqual([0, 1, 1, 2, 2, 3, 3, 3]);
    expect(sent()[0]).toMatchObject({
      urgency: 'high',
      payload: { notification: { title: 'Pedido novo #7 esperando', renotify: true } },
    });
    expect(sent()[0].payload.pedidolocal.relativeUrl).toBe(
      `/dashboard/orders/open?store=${scope.storeId}&order=${id}`,
    );
    expect(JSON.stringify(sent())).not.toMatch(/85999990000|Ana/);
  });

  it('para assim que qualquer pessoa abre o pedido; marcar como lido não para', async () => {
    const owner = await person();
    const attendant = await person('ATTENDANT');
    await device(owner.userId);
    const { id } = await order();
    await publish('NEW_ORDER', { refId: id });
    const reader = (who: typeof owner, tenantRole: TenantRole) => ({
      ...scope,
      userId: who.userId,
      tenantRole,
      permissionOverrides: {},
    });
    await store.markAllNotificationsRead(reader(owner, 'OWNER'), noon);
    await run(1);
    expect(sent()).toHaveLength(1);
    await store.openOrder(reader(attendant, 'ATTENDANT'), id);
    await run(3);
    await run(5);
    expect(sent()).toHaveLength(1);
  });

  it('duas execuções ao mesmo tempo mandam um aviso só por aparelho', async () => {
    const owner = await person();
    await device(owner.userId);
    await device(owner.userId);
    await publish('PIX_TO_CONFIRM');
    await Promise.all([run(), run(), run()]);
    await run();
    expect(sent()).toHaveLength(2);
  });

  it('loja fechada segura o aviso comum até abrir; o urgente passa', async () => {
    await device((await person()).userId);
    mocks.availability.mockResolvedValue({ state: 'CLOSED_BY_SCHEDULE' });
    const { id } = await order();
    await publish('PIX_TO_CONFIRM');
    await publish('DELIVERY_ISSUE');
    await publish('NEW_ORDER', { refId: id });
    await run();
    await run(1);
    expect(sentTitles().sort()).toEqual(['Título DELIVERY_ISSUE', 'Título NEW_ORDER esperando']);
    const held = (await deliveries()).find((row) => row.status === 'PENDING');
    expect(held).toMatchObject({ attempts: 0 });

    mocks.availability.mockResolvedValue({ state: 'OPEN' });
    await run(11);
    expect(sentTitles()).toContain('Título PIX_TO_CONFIRM');
  });

  it('desligar "Silenciar" deixa o aviso comum tocar com a loja fechada', async () => {
    const owner = await person();
    await device(owner.userId);
    mocks.availability.mockResolvedValue({ state: 'MANUALLY_CLOSED' });
    await savePushPreference(owner, 'muteWhenClosed', false);
    await publish('PIX_TO_CONFIRM');
    await run();
    expect(sent()).toHaveLength(1);
  });

  it('a preferência é por pessoa e não tira nada do sininho', async () => {
    const owner = await person();
    const manager = await person('MANAGER');
    const ownerDevice = await device(owner.userId);
    const managerDevice = await device(manager.userId);
    await savePushPreference(owner, 'payment', false);
    await publish('PIX_TO_CONFIRM');
    await publish('REVIEW');
    await run();
    const rows = await deliveries();
    const statusOf = (associationId: string) =>
      rows.filter((row) => row.associationId === associationId).map((row) => row.status);
    expect(sent()).toHaveLength(1);
    expect(statusOf(ownerDevice.id)).toEqual(['SKIPPED', 'SKIPPED']);
    expect(statusOf(managerDevice.id).sort()).toEqual(['SENT', 'SKIPPED']);
    const page = await store.listNotifications(
      { ...scope, userId: owner.userId, tenantRole: 'OWNER', permissionOverrides: {} },
      { filter: 'all' },
    );
    expect([page.pending.length, page.items.length]).toEqual([1, 1]);
  });

  it('fatura toca só para o dono, sem o valor, e espera a manhã', async () => {
    const owner = await person();
    await device(owner.userId);
    for (const role of ['MANAGER', 'ATTENDANT', 'KITCHEN'] as const) {
      await device((await person(role)).userId);
    }
    await publish('INVOICE', { title: 'Fatura de janeiro', body: 'R$ 99,90 vence dia 10' });
    await run(-13 * 60);
    expect(sent()).toHaveLength(0);
    await run();
    await run(10);
    expect(sentTitles()).toEqual(['Fatura de janeiro']);
    expect(JSON.stringify(sent())).not.toContain('99,90');
  });

  it('push com falha tenta de novo só onde falhou e não mexe no sininho', async () => {
    const owner = await person();
    await device(owner.userId);
    await device(owner.userId);
    const notice = await publish('PIX_TO_CONFIRM');
    mocks.send.mockRejectedValueOnce(Object.assign(new Error('x'), { statusCode: 503 }));
    await run();
    expect(sent()).toHaveLength(2);
    await run(30);
    await run(60);
    expect(sent()).toHaveLength(3);
    expect((await deliveries()).map((row) => row.status)).toEqual(['SENT', 'SENT']);
    expect(await db.storeNotification.count({ where: { id: notice.id, resolvedAt: null } })).toBe(
      1,
    );
  });

  it('endereço expirado remove o aparelho', async () => {
    const association = await device((await person()).userId);
    mocks.send.mockRejectedValue(Object.assign(new Error('x'), { statusCode: 410 }));
    await publish('PIX_TO_CONFIRM');
    await run();
    expect((await deliveries())[0]!.status).toBe('REVOKED');
    expect(
      await db.storeStaffPushSubscription.findUnique({ where: { id: association.id } }),
    ).toMatchObject({ disabledAt: expect.any(Date) });
    await publish('PIX_TO_CONFIRM');
    await run();
    expect(sent()).toHaveLength(1);
  });

  it('quem saiu da equipe não recebe nem o que já estava na fila', async () => {
    const owner = await person();
    await device(owner.userId);
    mocks.availability.mockResolvedValue({ state: 'CLOSED_BY_SCHEDULE' });
    await publish('PIX_TO_CONFIRM');
    await run();
    await disableMemberPushDevices(db, owner);
    mocks.availability.mockResolvedValue({ state: 'OPEN' });
    await run(15);
    expect(sent()).toHaveLength(0);
    expect((await deliveries())[0]).toMatchObject({
      status: 'SKIPPED',
      lastError: 'device_not_allowed',
    });
  });

  it('aviso resolvido, lido ou antigo não toca', async () => {
    const owner = await person();
    await device(owner.userId);
    const resolved = await publish('PIX_TO_CONFIRM');
    await db.storeNotification.update({ where: { id: resolved.id }, data: { resolvedAt: noon } });
    const read = await publish('PIX_TO_CONFIRM');
    await db.storeNotificationRead.create({
      data: { notificationId: read.id, userId: owner.userId },
    });
    const old = await publish('PIX_TO_CONFIRM', {
      occurredAt: new Date(noon.getTime() - 2 * HOUR),
    });
    expect(old.pushDueAt).toBeNull();
    await run();
    expect(sent()).toHaveLength(0);
  });

  it('anúncio só toca se pedido; "Importante" passa por quem desligou as novidades', async () => {
    await device((await person()).userId);
    await publish('ANNOUNCEMENT', { title: 'Só sininho', push: false });
    await publish('ANNOUNCEMENT', { title: 'Dica', push: true, data: { type: 'NEWS' } });
    await publish('ANNOUNCEMENT', { title: 'Parada', push: true, data: { type: 'MAINTENANCE' } });
    await run();
    expect(sentTitles()).toEqual(['Parada']);
  });

  it('o mesmo aparelho em duas lojas diz de qual loja é', async () => {
    const owner = await person();
    const { webPushSubscriptionId } = await device(owner.userId);
    const other = await db.store.create({
      data: { tenantId: scope.tenantId, name: 'Filial', slug: `loja-${randomUUID()}` },
    });
    await device(owner.userId, other.id, webPushSubscriptionId);
    await publish('PIX_TO_CONFIRM');
    await run();
    expect(sent()).toHaveLength(1);
    expect(sent()[0].payload.notification.body).toBe('Loja • Texto do aviso');
  });
});
