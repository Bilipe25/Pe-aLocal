// @vitest-environment node
import { randomUUID } from 'node:crypto';

import type { TenantRole } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { resolveTestDatabaseUrl } from '../support/local-database';

// Avisos do Super Admin contra um Postgres de verdade. Só roda com
// TEAM_TEST_DATABASE_URL apontando para um banco local descartável.
const databaseUrl = resolveTestDatabaseUrl(process.env.TEAM_TEST_DATABASE_URL);
const auth = vi.hoisted(() => ({ requireSuperAdmin: vi.fn() }));

vi.mock('@/server/auth', () => auth);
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

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;

describe.skipIf(!databaseUrl)('avisos do Super Admin no banco', { timeout: 30_000 }, async () => {
  vi.stubEnv('DATABASE_URL', databaseUrl ?? '');
  vi.stubEnv('STORE_NOTIFICATIONS_ENABLED', 'true');
  if (!databaseUrl) return;
  const { getDb } = await import('@/server/database/client');
  const admin = await import('@/server/services/platform-announcement.service');
  const delivery = await import('@/server/services/platform-announcement-delivery.service');
  const store = await import('@/server/services/store-notification.service');
  const { cleanUpNotifications } =
    await import('@/server/services/store-notification-sweep.service');
  const { toBrasiliaInput } = await import('@/domain/notifications/announcements');
  const db = getDb();

  type Scope = { tenantId: string; storeId: string };

  async function createStore(name = 'Loja', isActive = true): Promise<Scope> {
    const tenant = await db.tenant.create({ data: { name, status: 'ACTIVE' } });
    const created = await db.store.create({
      data: { tenantId: tenant.id, name, slug: `loja-${randomUUID()}`, isActive },
    });
    return { tenantId: tenant.id, storeId: created.id };
  }

  async function createUser(name: string) {
    return db.user.create({
      data: { id: randomUUID(), name, email: `${randomUUID()}@exemplo.test` },
    });
  }

  async function reader(scope: Scope, tenantRole: TenantRole = 'OWNER') {
    const user = await createUser(tenantRole);
    return { ...scope, userId: user.id, tenantRole, permissionOverrides: {} };
  }

  const input = (stores: Scope[], value: Record<string, unknown> = {}) => ({
    id: null,
    requestKey: randomUUID(),
    type: 'NEWS',
    title: 'Relatórios novos',
    message: 'Veja quanto cada produto vendeu.',
    audience: 'CHOSEN',
    storeIds: stores.map((item) => item.storeId),
    target: 'reports',
    scheduledFor: null,
    bannerUntil: null,
    expectedStores: stores.length,
    pushEnabled: false,
    ...value,
  });

  const later = (ms: number) => toBrasiliaInput(new Date(Date.now() + ms));
  const inBell = (scope: Scope) =>
    db.storeNotification.count({ where: { ...scope, kind: 'ANNOUNCEMENT' } });

  let a: Scope;
  let b: Scope;
  let superAdminId: string;
  beforeEach(async () => {
    // Cada teste conta só as próprias lojas.
    await db.store.updateMany({ data: { isActive: false } });
    await db.platformAnnouncement.deleteMany();
    [a, b] = [await createStore('A'), await createStore('B')];
    superAdminId = (await createUser('Super Admin')).id;
    auth.requireSuperAdmin.mockReset().mockResolvedValue({ userId: superAdminId });
  });

  it('chega só às lojas escolhidas, para dono e gerente, e registra quem enviou', async () => {
    const { id, deliveredTo } = await admin.saveAnnouncement(input([a]));
    expect([...deliveredTo]).toEqual([a.storeId]);
    expect([await inBell(a), await inBell(b)]).toEqual([1, 0]);

    // O gerente recebe, mas sem o link: Relatórios só abre se o dono liberar.
    const links = { OWNER: '/dashboard/reports', MANAGER: null };
    for (const role of ['OWNER', 'MANAGER'] as const) {
      const page = await store.listNotifications(await reader(a, role), { filter: 'news' });
      expect(page.items).toMatchObject([
        { title: 'Relatórios novos', href: links[role], needsAction: false },
      ]);
    }
    const attendant = await reader(a, 'ATTENDANT');
    expect((await store.listNotifications(attendant, { filter: 'all' })).items).toEqual([]);
    expect(await db.platformAnnouncement.findUnique({ where: { id } })).toMatchObject({
      status: 'SENT',
      createdById: superAdminId,
    });
    expect(await db.auditLog.findMany({ where: { entityId: id } })).toMatchObject([
      { userId: superAdminId, action: 'CREATE', entity: 'PlatformAnnouncement' },
    ]);
  });

  it('toque duplo cria e entrega um aviso só', async () => {
    const same = input([a, b]);
    const results = await Promise.all([1, 2, 3].map(() => admin.saveAnnouncement(same)));
    expect(new Set(results.map((result) => result.id)).size).toBe(1);
    expect(await db.platformAnnouncement.count()).toBe(1);
    expect([await inBell(a), await inBell(b)]).toEqual([1, 1]);
  });

  it('separa em teste, com fatura atrasada e todas; loja desativada fica de fora', async () => {
    await createStore('Desativada', false);
    const day = new Date('2999-01-01');
    await db.storeSubscription.create({
      data: {
        ...a,
        planKey: 'ESSENTIAL',
        monthlyPriceCents: 5000,
        billingSituation: 'TRIAL',
        trialStartsOn: new Date('2020-01-01'),
        trialEndsOn: day,
        billingDay: 1,
        nextDueOn: day,
      },
    });
    const invoice = (scope: Scope, dueOn: string, periodKey: string) =>
      db.storeInvoice.create({
        data: { ...scope, periodKey, kind: 'MONTHLY', amountCents: 5000, dueOn: new Date(dueOn) },
      });
    await invoice(b, '2020-01-10', '2020-01');
    await invoice(a, '2999-01-10', '2999-01');

    const audience = await admin.getAnnouncementAudience();
    expect(audience).toMatchObject({ trial: 1, overdue: 1 });
    expect(audience.stores.map((item) => item.name)).toEqual(['A', 'B']);

    await admin.saveAnnouncement(input([], { audience: 'OVERDUE', expectedStores: 1 }));
    expect([await inBell(a), await inBell(b)]).toEqual([0, 1]);
    await admin.saveAnnouncement(input([], { audience: 'TRIAL', expectedStores: 1 }));
    expect([await inBell(a), await inBell(b)]).toEqual([1, 1]);
  });

  it('não envia se a quantidade mudou depois da confirmação', async () => {
    await expect(
      admin.saveAnnouncement(input([], { audience: 'ALL', expectedStores: 1 })),
    ).rejects.toThrow('Agora este aviso vai para 2 lojas');
    expect(await db.platformAnnouncement.count()).toBe(0);
  });

  it('recusa quem não é Super Admin, endereço livre, texto longo e faixa sem prazo válido', async () => {
    for (const value of [
      { target: 'https://exemplo.test' },
      { title: 'x'.repeat(61) },
      { message: 'x'.repeat(241) },
      { bannerUntil: later(-HOUR) },
      { scheduledFor: later(-HOUR) },
    ]) {
      await expect(admin.saveAnnouncement(input([a], value))).rejects.toThrow('Revise');
    }
    auth.requireSuperAdmin.mockRejectedValue(new Error('negado'));
    await expect(admin.saveAnnouncement(input([a]))).rejects.toThrow('negado');
    await expect(admin.listAnnouncements(1)).rejects.toThrow('negado');
    await expect(admin.withdrawAnnouncement(randomUUID())).rejects.toThrow('negado');
    expect(await db.platformAnnouncement.count()).toBe(0);
  });

  it('agendado pode ser editado, só sai na hora e usa o público daquele momento', async () => {
    const { id } = await admin.saveAnnouncement(
      input([], { audience: 'ALL', scheduledFor: later(2 * HOUR), expectedStores: 2 }),
    );
    await admin.saveAnnouncement(
      input([], {
        id,
        title: 'Texto corrigido',
        audience: 'ALL',
        scheduledFor: later(3 * HOUR),
        expectedStores: 2,
      }),
    );
    const c = await createStore('C');
    expect((await delivery.sweepAnnouncements(db, new Date(Date.now() + 2.5 * HOUR))).size).toBe(0);

    const due = new Date(Date.now() + 3 * HOUR);
    // Duas varreduras ao mesmo tempo não repetem.
    await Promise.all([delivery.sweepAnnouncements(db, due), delivery.sweepAnnouncements(db, due)]);
    for (const scope of [a, b, c]) expect(await inBell(scope)).toBe(1);
    expect(await db.storeNotification.findFirst({ where: a })).toMatchObject({
      title: 'Texto corrigido',
    });
    await expect(admin.cancelAnnouncement(id)).rejects.toThrow('já foi enviado');
    await expect(
      admin.saveAnnouncement(input([a], { id, scheduledFor: later(5 * HOUR) })),
    ).rejects.toThrow('já foi enviado');
  });

  it('cancelado nunca sai', async () => {
    const { id } = await admin.saveAnnouncement(input([a], { scheduledFor: later(HOUR) }));
    await admin.cancelAnnouncement(id);
    await delivery.sweepAnnouncements(db, new Date(Date.now() + DAY));
    expect(await inBell(a)).toBe(0);
    expect((await admin.getAnnouncement(id))?.status).toBe('CANCELLED');
  });

  it('a loja conta como lida na primeira pessoa, e a hora não muda', async () => {
    const { id } = await admin.saveAnnouncement(input([a, b]));
    const [owner, manager, attendant] = [
      await reader(a),
      await reader(a, 'MANAGER'),
      await reader(a, 'ATTENDANT'),
    ];
    const firstRead = async () =>
      (await admin.getAnnouncement(id))?.stores.map((item) => item.firstReadAt);

    await store.markAllNotificationsRead(attendant, new Date());
    expect(await firstRead()).toEqual([null, null]);
    await store.markAllNotificationsRead(manager, new Date());
    const [readAt, other] = (await firstRead())!;
    expect(readAt).toBeInstanceOf(Date);
    expect(Math.abs(readAt!.getTime() - Date.now())).toBeLessThan(60_000);
    expect(other).toBeNull();

    const [notice] = (await store.listNotifications(owner, { filter: 'news' })).items;
    await store.openNotification(owner, notice!.id);
    expect((await firstRead())![0]).toEqual(readAt);
    expect((await admin.listAnnouncements(1)).rows).toMatchObject([
      { id, stores: 2, delivered: 2, read: 1 },
    ]);
  });

  it('retirado some do sininho e da faixa, mas fica no histórico com quem leu', async () => {
    const { id } = await admin.saveAnnouncement(input([a, b], { bannerUntil: later(DAY) }));
    const owner = await reader(a);
    await store.markAllNotificationsRead(owner, new Date());
    // Ler no sininho não fecha a faixa.
    expect((await store.getNotificationSummary(owner)).banner?.id).toBe(id);

    expect((await admin.withdrawAnnouncement(id)).size).toBe(2);
    expect([await inBell(a), await inBell(b)]).toEqual([0, 0]);
    expect((await store.getNotificationSummary(owner)).banner).toBeNull();
    const history = await admin.getAnnouncement(id);
    expect(history).toMatchObject({ status: 'WITHDRAWN' });
    expect(history?.stores.filter((item) => item.firstReadAt)).toHaveLength(1);
    await delivery.sweepAnnouncements(db, new Date());
    expect(await inBell(a)).toBe(0);
  });

  it('fechar a faixa vale só para a pessoa, conta como lido e não alcança outra loja', async () => {
    const { id } = await admin.saveAnnouncement(input([a], { bannerUntil: later(DAY) }));
    const [owner, manager, attendant, stranger] = [
      await reader(a),
      await reader(a, 'MANAGER'),
      await reader(a, 'ATTENDANT'),
      await reader(b),
    ];
    expect((await store.getNotificationSummary(attendant)).banner).toBeNull();
    expect((await store.getNotificationSummary(stranger)).banner).toBeNull();
    await store.dismissBanner(stranger, id);
    expect(await db.platformAnnouncementDismissal.count({ where: { announcementId: id } })).toBe(0);

    await store.dismissBanner(owner, id);
    await store.dismissBanner(owner, id);
    expect(await store.getNotificationSummary(owner)).toMatchObject({ banner: null, news: 0 });
    expect((await store.getNotificationSummary(manager)).banner?.id).toBe(id);
    expect((await admin.getAnnouncement(id))?.stores[0]?.firstReadAt).toBeInstanceOf(Date);
  });

  it('faixa acaba na data; o aviso continua no sininho', async () => {
    const { id } = await admin.saveAnnouncement(input([a], { bannerUntil: later(DAY) }));
    await db.platformAnnouncement.update({
      where: { id },
      data: { bannerUntil: new Date(Date.now() - 1_000) },
    });
    expect((await store.getNotificationSummary(await reader(a))).banner).toBeNull();
    expect(await inBell(a)).toBe(1);
  });

  it('entrega que parou pela metade termina depois, sem repetir quem já recebeu', async () => {
    const { id } = await admin.saveAnnouncement(input([a, b]));
    await db.storeNotification.deleteMany({ where: b });
    await db.platformAnnouncementStore.updateMany({
      where: { announcementId: id, storeId: b.storeId },
      data: { deliveredAt: null, attempts: 2 },
    });
    await db.platformAnnouncement.update({ where: { id }, data: { status: 'SENDING' } });
    expect([...(await delivery.sweepAnnouncements(db, new Date()))]).toEqual([b.storeId]);
    expect([await inBell(a), await inBell(b)]).toEqual([1, 1]);
    expect((await admin.getAnnouncement(id))?.status).toBe('SENT');
  });

  it('só apaga depois de 90 dias o que foi resolvido ou só informa', async () => {
    const daysAgo = (days: number) => new Date(Date.now() - days * DAY);
    const add = (key: string, kind: 'REVIEW' | 'INVOICE', days: number) =>
      store.publishStoreNotification(a, {
        kind,
        dedupeKey: key,
        title: key,
        occurredAt: daysAgo(days),
      });
    await add('info-antiga', 'REVIEW', 91);
    await add('info-recente', 'REVIEW', 89);
    await add('pendente-antiga', 'INVOICE', 200);
    await add('resolvida-antiga', 'INVOICE', 200);
    await add('resolvida-ontem', 'INVOICE', 200);
    const resolve = (dedupeKey: string, days: number) =>
      db.storeNotification.updateMany({
        where: { ...a, dedupeKey },
        data: { resolvedAt: daysAgo(days), resolvedReason: 'PAID' },
      });
    await resolve('resolvida-antiga', 91);
    await resolve('resolvida-ontem', 1);

    await cleanUpNotifications(db, new Date());
    const left = await db.storeNotification.findMany({ where: a, select: { dedupeKey: true } });
    expect(left.map((row) => row.dedupeKey).sort()).toEqual([
      'info-recente',
      'pendente-antiga',
      'resolvida-ontem',
    ]);
  });
});
