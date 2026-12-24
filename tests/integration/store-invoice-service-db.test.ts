// @vitest-environment node
import { randomUUID } from 'node:crypto';

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { resolveTestDatabaseUrl } from '../support/local-database';

// Ações da cobrança contra um Postgres de verdade, com datas simuladas. Só roda
// com BILLING_TEST_DATABASE_URL apontando para um banco local descartável.
const databaseUrl = resolveTestDatabaseUrl(process.env.BILLING_TEST_DATABASE_URL);

const auth = vi.hoisted(() => ({ session: null as Record<string, unknown> | null }));
vi.mock('server-only', () => ({}));
vi.mock('@/server/services/auth.service', () => ({
  validateCurrentSession: async () => auth.session,
}));
vi.mock('@/server/database/client', async () => {
  const { PrismaPg } = await import('@prisma/adapter-pg');
  const { PrismaClient } = await import('@prisma/client');
  let client: InstanceType<typeof PrismaClient> | undefined;
  return {
    getDb: () =>
      (client ??= new PrismaClient({
        adapter: new PrismaPg({ connectionString: process.env.BILLING_TEST_DATABASE_URL, max: 5 }),
      })),
  };
});

/** Meio-dia em São Paulo. */
const at = (day: string) => new Date(`${day}T15:00:00Z`);
const dayOf = (date: Date | null) => date?.toISOString().slice(0, 10) ?? null;

describe.skipIf(!databaseUrl)('ações da cobrança', { timeout: 15_000 }, async () => {
  if (!databaseUrl) return;
  const { getDb } = await import('@/server/database/client');
  const invoices = await import('@/server/services/store-invoice.service');
  const { setStoreBillingSituation, setStorePlanPrice } =
    await import('@/server/services/store-billing-situation.service');
  const board = await import('@/server/services/admin-billing.service');
  const settings = await import('@/server/services/platform-billing-settings.service');
  const owner = await import('@/server/services/owner-billing.service');
  const db = getDb();

  let scope = { tenantId: '', storeId: '' };
  let ownerId = '';
  let adminId = '';

  async function createUser() {
    const id = randomUUID();
    await db.user.create({ data: { id, name: 'Pessoa', email: `${id}@exemplo.com` } });
    return id;
  }
  async function createStore() {
    const storeId = randomUUID();
    const tenant = await db.tenant.create({
      data: { name: 'Teste', stores: { create: { id: storeId, name: 'Loja', slug: storeId } } },
    });
    return { tenantId: tenant.id, storeId };
  }
  const asAdmin = () => {
    auth.session = { userId: adminId, platformRole: 'SUPER_ADMIN', tenantRole: null };
  };
  const asMember = (tenantRole = 'OWNER', tenantId = scope.tenantId) => {
    auth.session = {
      userId: ownerId,
      platformRole: 'USER',
      tenantRole,
      tenantId,
      permissionOverrides: {},
    };
  };
  const createInvoice = (dueOn = '2027-01-07', data = {}) =>
    db.storeInvoice.create({
      data: {
        ...scope,
        kind: 'MONTHLY',
        periodKey: dueOn.slice(0, 7),
        amountCents: 4990,
        dueOn: new Date(dueOn),
        ...data,
      },
    });
  const read = (id: string) => db.storeInvoice.findUniqueOrThrow({ where: { id } });
  const subscription = () =>
    db.storeSubscription.findUniqueOrThrow({ where: { storeId: scope.storeId } });
  const pausesOn = async () => dayOf((await subscription()).pausesOn);
  const events = async () =>
    (
      await db.storeBillingEvent.findMany({
        where: { storeId: scope.storeId },
        orderBy: { createdAt: 'asc' },
      })
    ).map((event) => event.type);
  const paid = { paidOn: '2027-01-14' };

  beforeEach(async () => {
    ownerId = await createUser();
    adminId = await createUser();
    scope = await createStore();
    asAdmin();
    await setStoreBillingSituation(
      scope,
      { situation: 'ACTIVE', nextDueOn: '2027-01-07' },
      at('2027-01-01'),
    );
    await db.storeBillingEvent.updateMany({
      where: { storeId: scope.storeId },
      data: { createdAt: at('2026-01-01') },
    });
  });

  it('"Já paguei" na véspera segura a pausa e a confirmação deixa a loja em dia', async () => {
    const invoice = await createInvoice();
    asMember();
    await invoices.reportInvoicePayment(invoice.id, at('2027-01-14'));
    await invoices.reportInvoicePayment(invoice.id, at('2027-01-14'));
    expect(await read(invoice.id)).toMatchObject({
      status: 'IN_REVIEW',
      reportedById: ownerId,
      confirmedAt: null,
      paidOn: null,
    });
    expect(await pausesOn()).toBeNull();

    asAdmin();
    await invoices.markInvoicePaid(invoice.id, paid, at('2027-01-16'));
    const confirmed = await read(invoice.id);
    expect(confirmed).toMatchObject({
      status: 'PAID',
      paymentMethod: 'PIX_MANUAL',
      confirmedById: adminId,
    });
    expect(dayOf(confirmed.paidOn)).toBe('2027-01-14');
    expect(await pausesOn()).toBeNull();
    expect(await events()).toEqual(['SITUATION_CHANGED', 'PAYMENT_REPORTED', 'PAYMENT_CONFIRMED']);
  });

  it('"Não encontrei o pagamento" devolve para pendente com 2 dias inteiros', async () => {
    const invoice = await createInvoice();
    asMember();
    await invoices.reportInvoicePayment(invoice.id, at('2027-01-14'));
    asAdmin();
    await invoices.rejectReportedPayment(invoice.id, at('2027-01-20'));
    expect(await read(invoice.id)).toMatchObject({ status: 'PENDING', reportedAt: null });
    expect(await pausesOn()).toBe('2027-01-23');
    await expect(invoices.rejectReportedPayment(invoice.id)).rejects.toThrow('em conferência');
  });

  it('dois cliques em "Marcar como paga" registram um pagamento só', async () => {
    const invoice = await createInvoice();
    await Promise.all([
      invoices.markInvoicePaid(invoice.id, paid, at('2027-01-14')),
      invoices.markInvoicePaid(invoice.id, paid, at('2027-01-14')),
    ]);
    expect((await events()).filter((type) => type === 'PAYMENT_CONFIRMED')).toHaveLength(1);
    expect((await read(invoice.id)).version).toBe(1);
  });

  it('"Já paguei" e cancelar ao mesmo tempo terminam em um estado só', async () => {
    const invoice = await createInvoice();
    asMember();
    const report = invoices.reportInvoicePayment(invoice.id, at('2027-01-14'));
    await new Promise((resolve) => setTimeout(resolve, 0));
    asAdmin();
    await Promise.allSettled([
      report,
      invoices.cancelInvoice(invoice.id, { reason: 'Engano' }, at('2027-01-14')),
    ]);
    expect((await read(invoice.id)).status).toBe('CANCELLED');
    expect(await pausesOn()).toBeNull();
  });

  it('desfazer volta ao que era, guarda o motivo e não pausa na hora', async () => {
    const invoice = await createInvoice();
    await invoices.markInvoicePaid(invoice.id, paid, at('2027-01-14'));
    await invoices.undoInvoicePayment(invoice.id, { reason: 'Loja errada' }, at('2027-02-10'));
    expect(await read(invoice.id)).toMatchObject({
      status: 'PENDING',
      paidOn: null,
      confirmedById: null,
      paymentMethod: null,
    });
    expect(await pausesOn()).toBe('2027-02-13');
    const event = await db.storeBillingEvent.findFirstOrThrow({
      where: { invoiceId: invoice.id, type: 'PAYMENT_UNDONE' },
    });
    expect(event).toMatchObject({ actorId: adminId, metadata: { reason: 'Loja errada' } });
  });

  it('pagamento automático usa a mesma função e não é desfeito à mão', async () => {
    const invoice = await createInvoice();
    const payment = {
      paidOn: '2027-01-07',
      paymentMethod: 'OTHER' as const,
      confirmedById: null,
      external: { provider: 'MERCADO_PAGO', paymentId: randomUUID() },
    };
    await invoices.confirmInvoicePayment(invoice.id, payment);
    await invoices.confirmInvoicePayment(invoice.id, payment);
    expect(await read(invoice.id)).toMatchObject({
      status: 'PAID',
      confirmedById: null,
      externalPaymentId: payment.external.paymentId,
    });
    await expect(invoices.undoInvoicePayment(invoice.id, { reason: 'Engano' })).rejects.toThrow(
      'automático',
    );
  });

  it('dá prazo só para frente e recalcula a pausa', async () => {
    const invoice = await createInvoice();
    await expect(
      invoices.extendInvoice(invoice.id, { until: '2027-01-14' }, at('2027-01-10')),
    ).rejects.toThrow('depois do prazo');
    await invoices.extendInvoice(invoice.id, { until: '2027-01-20' }, at('2027-01-10'));
    expect(await pausesOn()).toBe('2027-01-21');
  });

  it('cancelar exige motivo, não vale para paga e tira a pausa', async () => {
    const invoice = await createInvoice();
    await expect(invoices.cancelInvoice(invoice.id, { reason: '' })).rejects.toThrow('Revise');
    await invoices.cancelInvoice(invoice.id, { reason: 'Cobrança repetida' });
    expect(await pausesOn()).toBeNull();
    await expect(invoices.markInvoicePaid(invoice.id, paid, at('2027-01-14'))).rejects.toThrow(
      'cancelada',
    );

    const other = await createInvoice('2027-02-07');
    await invoices.markInvoicePaid(other.id, paid, at('2027-01-14'));
    await expect(invoices.cancelInvoice(other.id, { reason: 'Engano' })).rejects.toThrow('Desfaça');
  });

  it('recusa pagamento no futuro e fatura avulsa sem chave Pix', async () => {
    const invoice = await createInvoice();
    await expect(
      invoices.markInvoicePaid(invoice.id, { paidOn: '2027-01-15' }, at('2027-01-14')),
    ).rejects.toThrow('futuro');
    await expect(
      invoices.createExtraInvoice(
        scope,
        { amountCents: 1500, dueOn: '2027-01-20', description: 'Placa de mesa' },
        at('2027-01-14'),
      ),
    ).rejects.toThrow('chave Pix');
  });

  it('cria fatura avulsa quando há chave Pix', async () => {
    const settings = (data: { pixKey: string | null; pixRecipientName: string | null }) =>
      db.platformBillingSettings.update({ where: { id: 'default' }, data });
    await settings({ pixKey: 'teste@exemplo.com', pixRecipientName: 'Teste' });
    try {
      const { invoiceId } = await invoices.createExtraInvoice(
        scope,
        { amountCents: 1500, dueOn: '2027-01-20', description: 'Placa de mesa' },
        at('2027-01-14'),
      );
      expect(await read(invoiceId)).toMatchObject({ kind: 'EXTRA', periodKey: null });
      expect(await pausesOn()).toBe('2027-01-28');
    } finally {
      await settings({ pixKey: null, pixRecipientName: null });
    }
  });

  it('dono de outra loja, gerente e atendente não mexem na fatura', async () => {
    const invoice = await createInvoice();
    const other = await createStore();
    asMember('OWNER', other.tenantId);
    await expect(invoices.reportInvoicePayment(invoice.id)).rejects.toMatchObject({
      statusCode: 404,
    });
    for (const role of ['MANAGER', 'ATTENDANT', 'WAITER', 'KITCHEN', 'COURIER']) {
      asMember(role);
      await expect(invoices.reportInvoicePayment(invoice.id)).rejects.toMatchObject({
        statusCode: 403,
      });
    }
    expect((await read(invoice.id)).status).toBe('PENDING');
  });

  it('o dono não executa nenhuma ação do Super Admin', async () => {
    const invoice = await createInvoice();
    asMember();
    const reason = { reason: 'Tentativa' };
    const attempts = [
      () => invoices.markInvoicePaid(invoice.id, paid),
      () => invoices.rejectReportedPayment(invoice.id),
      () => invoices.extendInvoice(invoice.id, { until: '2028-01-01' }),
      () => invoices.cancelInvoice(invoice.id, reason),
      () => invoices.undoInvoicePayment(invoice.id, reason),
      () => invoices.createExtraInvoice(scope, {}),
      () => setStoreBillingSituation(scope, { situation: 'EXEMPT' }),
      () => setStorePlanPrice(scope, { planId: 'monthly', agreedPriceCents: 1 }),
    ];
    for (const attempt of attempts) {
      await expect(attempt()).rejects.toMatchObject({ statusCode: 403 });
    }
  });

  it('isentar tira a pausa e avisa das faturas abertas; voltar a cobrar recalcula', async () => {
    const invoice = await createInvoice();
    await invoices.extendInvoice(invoice.id, { until: '2027-01-20' }, at('2027-01-10'));
    await expect(setStoreBillingSituation(scope, { situation: 'EXEMPT' })).resolves.toEqual({
      situation: 'EXEMPT',
      openInvoices: 1,
    });
    expect(await subscription()).toMatchObject({ pausesOn: null, nextDueOn: null });
    await setStoreBillingSituation(
      scope,
      { situation: 'ACTIVE', nextDueOn: '2027-02-28', billingDay: 31 },
      at('2027-01-25'),
    );
    expect((await subscription()).billingDay).toBe(31);
    expect(await pausesOn()).toBe('2027-01-21');
  });

  it('loja antiga em teste não perde dias ao entrar na cobrança', async () => {
    scope = await createStore();
    await db.storeSubscription.create({
      data: {
        ...scope,
        planKey: 'COMPLETE',
        monthlyPriceCents: 5000,
        trialEndsAt: at('2027-01-14'),
        createdAt: at('2026-12-15'),
      },
    });
    const trial = (trialEndsOn: string) =>
      setStoreBillingSituation(scope, { situation: 'TRIAL', trialEndsOn }, at('2026-12-23'));
    await expect(trial('2027-01-10')).rejects.toThrow('14/01/2027');
    await trial('2027-01-14');
    const first = await subscription();
    expect(first).toMatchObject({ billingSituation: 'TRIAL', planId: 'monthly', billingDay: 17 });
    expect([first.trialStartsOn, first.trialEndsOn, first.nextDueOn].map(dayOf)).toEqual([
      '2026-12-15',
      '2027-01-14',
      '2027-01-17',
    ]);
    await trial('2027-01-31');
    expect(dayOf((await subscription()).nextDueOn)).toBe('2027-02-03');
    await expect(trial('2027-01-20')).rejects.toThrow('31/01/2027');
  });

  it('mudar o valor combinado não altera fatura existente', async () => {
    const invoice = await createInvoice();
    const price = { planId: 'monthly', agreedPriceCents: 3990 };
    await setStorePlanPrice(scope, price);
    await setStorePlanPrice(scope, price);
    expect((await read(invoice.id)).amountCents).toBe(4990);
    expect((await events()).filter((type) => type === 'PRICE_CHANGED')).toHaveLength(1);
  });

  it('a lista soma o mês e mostra o detalhe com o histórico', async () => {
    const read = () =>
      board.getBillingBoard({ filter: 'all', query: '', page: 1 }, at('2027-01-14'));
    const before = await read();
    const late = await createInvoice();
    const next = await createInvoice('2027-02-07');
    const old = await createInvoice('2026-12-07');
    await invoices.markInvoicePaid(old.id, { paidOn: '2027-01-02' }, at('2027-01-14'));
    const after = await read();
    const grew = (key: 'received' | 'receivable' | 'overdue') =>
      after.totals[key].cents - before.totals[key].cents;
    expect([grew('received'), grew('receivable'), grew('overdue')]).toEqual([4990, 4990, 4990]);
    expect(after.missingSetup).toHaveLength(3);

    const detail = await board.getStoreBillingDetail(scope.storeId, at('2027-01-14'));
    expect(detail).toMatchObject({
      status: { kind: 'OVERDUE', days: 7, invoiceId: late.id },
      situation: 'ACTIVE',
      planName: 'Mensal',
    });
    expect(detail?.invoices.map(({ id }) => id)).toEqual([next.id, late.id, old.id]);
    expect(detail?.events[0]).toMatchObject({ type: 'PAYMENT_CONFIRMED' });
    expect(await board.getStoreBillingDetail(randomUUID())).toBeNull();
  });

  it('só o Super Admin lê cobranças e muda a configuração', async () => {
    asMember();
    const attempts = [
      () => board.getBillingBoard({ filter: 'all', query: '', page: 1 }),
      () => board.getStoreBillingDetail(scope.storeId),
      () => board.countInvoicesToReview(),
      () => settings.getPlatformBillingSettings(),
      () => settings.updatePlatformBillingSettings({}),
      () => settings.savePlatformPlan(null, {}),
    ];
    for (const attempt of attempts) {
      await expect(attempt()).rejects.toMatchObject({ statusCode: 403 });
    }
  });

  it('mudar os dias de atraso refaz a data da pausa e não guarda a chave na auditoria', async () => {
    const invoice = await createInvoice();
    await invoices.extendInvoice(invoice.id, { until: '2027-01-15' }, at('2027-01-10'));
    expect(await pausesOn()).toBe('2027-01-16');
    const base = {
      pixKeyType: null,
      pixKey: '',
      pixRecipientName: '',
      trialDays: '30',
      firstInvoiceDays: '3',
      overdueDaysToPause: '7',
    };
    const pixKey = 'cobranca-teste@exemplo.com';
    try {
      await settings.updatePlatformBillingSettings({
        ...base,
        pixKeyType: 'EMAIL',
        pixKey,
        pixRecipientName: 'Teste',
        overdueDaysToPause: '10',
      });
      expect(await pausesOn()).toBe('2027-01-18');
      const audits = await db.auditLog.findMany({ where: { userId: adminId } });
      expect(audits).toHaveLength(1);
      expect(JSON.stringify(audits)).not.toContain(pixKey);
    } finally {
      await settings.updatePlatformBillingSettings(base);
    }
    await expect(
      settings.updatePlatformBillingSettings({ ...base, pixKeyType: 'CPF', pixKey: '123' }),
    ).rejects.toThrow('Revise');
  });

  it('plano padrão não fica indisponível', async () => {
    await expect(
      settings.savePlatformPlan('monthly', {
        name: 'Mensal',
        monthlyPriceCents: null,
        isActive: false,
      }),
    ).rejects.toThrow('padrão');
  });

  it('o dono vê só a cobrança do próprio estabelecimento', async () => {
    const invoice = await createInvoice();
    asMember();
    const billing = await owner.getOwnerBilling(scope.storeId, at('2027-01-10'));
    expect(billing).toMatchObject({
      situation: 'ACTIVE',
      status: { kind: 'OVERDUE', days: 3, invoiceId: invoice.id },
    });
    expect((await owner.getOwnerInvoice(invoice.id)).invoice.id).toBe(invoice.id);

    const other = await createStore();
    asMember('OWNER', other.tenantId);
    await expect(owner.getOwnerBilling(scope.storeId)).rejects.toMatchObject({ statusCode: 404 });
    await expect(owner.getOwnerInvoice(invoice.id)).rejects.toMatchObject({ statusCode: 404 });

    for (const role of ['MANAGER', 'ATTENDANT']) {
      asMember(role);
      await expect(owner.getOwnerBilling(scope.storeId)).rejects.toMatchObject({ statusCode: 403 });
      await expect(owner.getOwnerInvoice(invoice.id)).rejects.toMatchObject({ statusCode: 403 });
    }
  });

  it('a chave Pix só aparece com fatura aberta, e o dono sabe quando o Pix não foi achado', async () => {
    const invoice = await createInvoice();
    await db.platformBillingSettings.update({
      where: { id: 'default' },
      data: { pixKeyType: 'EMAIL', pixKey: 'teste@exemplo.com', pixRecipientName: 'Teste' },
    });
    try {
      const open = () => {
        asMember();
        return owner.getOwnerInvoice(invoice.id, at('2027-01-10'));
      };
      expect(await open()).toMatchObject({
        pix: { key: 'teste@exemplo.com', recipientName: 'Teste' },
        paymentNotFound: false,
      });
      await invoices.reportInvoicePayment(invoice.id, at('2027-01-10'));
      expect((await open()).invoice.status).toBe('IN_REVIEW');
      asAdmin();
      await invoices.rejectReportedPayment(invoice.id, at('2027-01-10'));
      expect(await open()).toMatchObject({
        paymentNotFound: true,
        invoice: { status: 'PENDING', extendedUntil: '2027-01-12' },
      });
      asAdmin();
      await invoices.markInvoicePaid(invoice.id, { paidOn: '2027-01-10' }, at('2027-01-10'));
      expect(await open()).toMatchObject({ pix: null, invoice: { status: 'PAID' } });
    } finally {
      await db.platformBillingSettings.update({
        where: { id: 'default' },
        data: { pixKeyType: null, pixKey: null, pixRecipientName: null },
      });
    }
  });

  it('no teste, o dono vê quando a primeira fatura aparece', async () => {
    const trial = await createStore();
    await setStoreBillingSituation(
      trial,
      { situation: 'TRIAL', trialEndsOn: '2027-01-04' },
      at('2026-12-23'),
    );
    asMember('OWNER', trial.tenantId);
    expect(await owner.getOwnerBilling(trial.storeId, at('2026-12-23'))).toMatchObject({
      status: { kind: 'TRIAL', days: 12 },
      nextDueOn: '2027-01-07',
      nextInvoiceOn: '2027-01-04',
      invoices: [],
    });
  });
});
