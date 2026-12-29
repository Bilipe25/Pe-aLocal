// @vitest-environment node
import { randomUUID } from 'node:crypto';

import type { TenantRole } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { resolveTestDatabaseUrl } from '../support/local-database';

// Central de notificações contra um Postgres de verdade. Só roda com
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

describe.skipIf(!databaseUrl)('notificações no banco', { timeout: 30_000 }, async () => {
  vi.stubEnv('DATABASE_URL', databaseUrl ?? '');
  if (!databaseUrl) return;
  const { getDb } = await import('@/server/database/client');
  const service = await import('@/server/services/store-notification.service');
  const db = getDb();

  async function createStore() {
    const slug = `loja-${randomUUID()}`;
    const tenant = await db.tenant.create({ data: { name: 'Loja', status: 'ACTIVE' } });
    const store = await db.store.create({ data: { tenantId: tenant.id, name: 'Loja', slug } });
    return { tenantId: tenant.id, storeId: store.id };
  }

  async function createReader(
    scope: { tenantId: string; storeId: string },
    tenantRole: TenantRole = 'OWNER',
  ) {
    const user = await db.user.create({
      data: { id: randomUUID(), name: tenantRole, email: `${randomUUID()}@exemplo.test` },
    });
    return { ...scope, userId: user.id, tenantRole, permissionOverrides: {} };
  }

  async function createOrder(scope: { tenantId: string; storeId: string }, orderNumber: number) {
    return db.order.create({
      data: {
        ...scope,
        orderNumber,
        customerName: 'Ana Souza',
        customerPhone: '85999990000',
        modality: 'PICKUP',
        subtotal: 1000,
        total: 1000,
        paymentMethod: 'PIX',
        idempotencyKey: randomUUID(),
        payment: { create: { method: 'PIX', status: 'PENDING', amount: 1000 } },
      },
    });
  }

  let scope: { tenantId: string; storeId: string };
  let owner: Awaited<ReturnType<typeof createReader>>;
  beforeEach(async () => {
    scope = await createStore();
    owner = await createReader(scope);
  });

  const review = (key: string, occurredAt?: Date) => ({
    kind: 'REVIEW' as const,
    dedupeKey: `review:${key}`,
    title: `Avaliação ${key}`,
    occurredAt,
  });
  const invoice = {
    kind: 'INVOICE' as const,
    dedupeKey: 'invoice:1',
    title: 'Fatura disponível',
    body: null as string | null,
    refId: 'fatura-1',
  };

  it('evento repetido, em sequência ou ao mesmo tempo, gera um só aviso', async () => {
    const results = await Promise.all(
      Array.from({ length: 5 }, () => service.publishStoreNotification(scope, review('1'))),
    );
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await service.publishStoreNotification(scope, review('1'))).toBe(false);
    expect(await db.storeNotification.count({ where: scope })).toBe(1);
  });

  it('ler é de cada pessoa; resolver vale para a loja', async () => {
    const other = await createReader(scope);
    await service.publishStoreNotification(scope, invoice);
    const [item] = (await service.listNotifications(owner, { filter: 'all' })).pending;
    await service.openNotification(owner, item!.id);

    expect(await service.getNotificationSummary(owner)).toMatchObject({ unread: 0, pending: 1 });
    expect(await service.getNotificationSummary(other)).toMatchObject({ unread: 1, pending: 1 });

    expect(await service.resolveStoreNotifications(scope, ['invoice:1'], 'PAID')).toBe(true);
    for (const reader of [owner, other]) {
      expect(await service.getNotificationSummary(reader)).toMatchObject({ unread: 0, pending: 0 });
      const page = await service.listNotifications(reader, { filter: 'all' });
      expect(page.pending).toEqual([]);
      expect(page.items).toMatchObject([{ resolved: true, action: null }]);
    }
    expect(await service.openNotification(other, item!.id)).toMatchObject({ state: 'resolved' });
    // Resolvido não volta.
    expect(
      await service.publishStoreNotification(scope, { ...invoice, title: 'Venceu', update: true }),
    ).toBe(false);
  });

  it('mudança de fase atualiza o mesmo aviso e volta a contar como não lido', async () => {
    await service.publishStoreNotification(scope, invoice);
    const [item] = (await service.listNotifications(owner, { filter: 'pending' })).items;
    await service.openNotification(owner, item!.id);
    const same = { ...invoice, update: true };
    expect(await service.publishStoreNotification(scope, same)).toBe(false);
    expect(await service.getNotificationSummary(owner)).toMatchObject({ unread: 0 });

    expect(await service.publishStoreNotification(scope, { ...same, body: 'Vence hoje' })).toBe(
      true,
    );
    expect(await service.getNotificationSummary(owner)).toMatchObject({ unread: 1, pending: 1 });
    expect(await db.storeNotification.count({ where: scope })).toBe(1);
  });

  it('marcar lidas não alcança o que chegou depois nem resolve pendências', async () => {
    await service.publishStoreNotification(scope, invoice);
    await service.publishStoreNotification(scope, review('1'));
    const { readAt } = await service.listNotifications(owner, { filter: 'all' });
    await new Promise((resolve) => setTimeout(resolve, 20));
    await service.publishStoreNotification(scope, review('2'));

    await service.markAllNotificationsRead(owner, new Date(readAt));
    await service.markAllNotificationsRead(owner, new Date(readAt));
    expect(await service.getNotificationSummary(owner)).toMatchObject({ unread: 1, pending: 1 });
  });

  it('atendente não vê nem abre fatura, nem marca como lida', async () => {
    const attendant = await createReader(scope, 'ATTENDANT');
    await service.publishStoreNotification(scope, invoice);
    const row = await db.storeNotification.findFirstOrThrow({ where: scope });

    expect(await service.getNotificationSummary(attendant)).toMatchObject({
      unread: 0,
      pending: 0,
    });
    for (const filter of ['all', 'pending', 'news'] as const) {
      const page = await service.listNotifications(attendant, { filter });
      expect([...page.pending, ...page.items]).toEqual([]);
    }
    expect(await service.openNotification(attendant, row.id)).toMatchObject({ state: 'missing' });
    await service.markAllNotificationsRead(attendant, new Date(Date.now() + 60_000));
    expect(await db.storeNotificationRead.count({ where: { userId: attendant.userId } })).toBe(0);
  });

  it('uma loja nunca lê, abre, marca ou resolve aviso de outra', async () => {
    const other = await createStore();
    const stranger = await createReader(other);
    await service.publishStoreNotification(scope, invoice);
    const row = await db.storeNotification.findFirstOrThrow({ where: scope });

    expect(await service.openNotification(stranger, row.id)).toMatchObject({ state: 'missing' });
    // Trocar só a loja, mantendo o estabelecimento, também não abre.
    const mixed = { ...stranger, storeId: scope.storeId };
    expect(await service.openNotification(mixed, row.id)).toMatchObject({ state: 'missing' });
    expect((await service.listNotifications(mixed, { filter: 'all' })).pending).toEqual([]);
    await service.markAllNotificationsRead(mixed, new Date(Date.now() + 60_000));
    expect(await service.resolveStoreNotifications(other, ['invoice:1'], 'X')).toBe(false);
    expect(await db.storeNotificationRead.count({ where: { notificationId: row.id } })).toBe(0);

    const order = await createOrder(scope, 1);
    expect(await service.recordOrderOpening(stranger, order.id)).toBe(false);
  });

  it('carrega aos poucos sem pular nem repetir, mesmo com horários iguais', async () => {
    const at = new Date('2026-12-26T12:00:00.000Z');
    for (let index = 0; index < 45; index += 1) {
      await service.publishStoreNotification(scope, review(String(index), at));
    }
    const ids: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await service.listNotifications(owner, { filter: 'all', cursor });
      ids.push(...page.items.map((item) => item.id));
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    expect(ids).toHaveLength(45);
    expect(new Set(ids).size).toBe(45);
    await expect(
      service.listNotifications(owner, { filter: 'all', cursor: 'qualquer coisa' }),
    ).rejects.toThrow('Atualize a tela');
  });

  it('o destaque para para todos quando a primeira pessoa abre, e segue se houver outro', async () => {
    const other = await createReader(scope, 'ATTENDANT');
    const orders = [await createOrder(scope, 1), await createOrder(scope, 2)];
    for (const order of orders) {
      await service.publishStoreNotification(scope, {
        kind: 'NEW_ORDER',
        dedupeKey: `order:${order.id}`,
        title: `Pedido #${order.orderNumber} esperando`,
        refId: order.id,
        data: {
          orderNumber: order.orderNumber,
          firstName: 'Ana',
          totalCents: 1000,
          modality: 'PICKUP',
        },
      });
    }
    const before = await service.getNotificationSummary(other);
    expect(before.newOrders.map((order) => order.orderNumber)).toEqual([1, 2]);

    const [first] = before.newOrders;
    expect(await service.openNotification(owner, first!.notificationId)).toMatchObject({
      state: 'open',
      orderOpened: true,
    });
    expect(await service.recordOrderOpening(other, first!.orderId)).toBe(false);
    const after = await service.getNotificationSummary(other);
    expect(after.newOrders.map((order) => order.orderNumber)).toEqual([2]);
    // Abrir não resolve: o pedido ainda precisa ser aceito.
    expect(after.pending).toBe(2);
  });
});
