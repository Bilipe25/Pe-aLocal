// @vitest-environment node
import { randomUUID } from 'node:crypto';

import { Client } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { resolveTestDatabaseUrl } from '../support/local-database';

// Garantias que só o banco dá: uma fatura por loja e mês, histórico sem aviso
// repetido e loja com fatura protegida. Só roda com BILLING_TEST_DATABASE_URL
// apontando para um banco local descartável já migrado.
const databaseUrl = resolveTestDatabaseUrl(process.env.BILLING_TEST_DATABASE_URL);

describe.skipIf(!databaseUrl)('cobrança das lojas no banco', () => {
  const db = new Client({ connectionString: databaseUrl ?? undefined });
  let tenantId = '';
  let storeId = '';

  beforeAll(() => db.connect());
  afterAll(() => db.end());

  async function createStore() {
    const ids = { tenantId: randomUUID(), storeId: randomUUID() };
    await db.query(`INSERT INTO tenants (id, name, "updatedAt") VALUES ($1, 'Teste', now())`, [
      ids.tenantId,
    ]);
    await db.query(
      `INSERT INTO stores (id, "tenantId", slug, name, "updatedAt") VALUES ($1, $2, $1, 'Loja', now())`,
      [ids.storeId, ids.tenantId],
    );
    return ids;
  }

  beforeEach(async () => {
    ({ tenantId, storeId } = await createStore());
  });

  async function invoice(values: Record<string, unknown> = {}) {
    const row: Record<string, unknown> = {
      id: randomUUID(),
      tenantId,
      storeId,
      kind: 'MONTHLY',
      periodKey: '2027-01',
      amountCents: 4990,
      dueOn: '2027-01-07',
      updatedAt: new Date(),
      ...values,
    };
    const columns = Object.keys(row);
    await db.query(
      `INSERT INTO store_invoices (${columns.map((name) => `"${name}"`).join(', ')})
       VALUES (${columns.map((_, index) => `$${index + 1}`).join(', ')})`,
      Object.values(row),
    );
    return row.id as string;
  }

  function subscription(columns = '', values = '') {
    return db.query(
      `INSERT INTO store_subscriptions
         (id, "tenantId", "storeId", "planKey", "monthlyPriceCents", "updatedAt"${columns})
       VALUES ($1, $2, $3, 'ESSENTIAL', 3000, now()${values})
       RETURNING "billingSituation", "nextDueOn", "pausesOn"`,
      [randomUUID(), tenantId, storeId],
    );
  }

  it('começa sem preço, sem chave Pix e com a pausa desligada', async () => {
    const settings = await db.query('SELECT * FROM platform_billing_settings');
    expect(settings.rows).toHaveLength(1);
    expect(settings.rows[0]).toMatchObject({
      pixKey: null,
      trialDays: 30,
      firstInvoiceDays: 3,
      overdueDaysToPause: 7,
      autoPauseEnabled: false,
    });
    const plans = await db.query('SELECT name, "monthlyPriceCents" FROM platform_plans');
    expect(plans.rows).toEqual([{ name: 'Mensal', monthlyPriceCents: null }]);
  });

  it('assinatura criada pelo aplicativo antigo nasce isenta', async () => {
    const { rows } = await subscription();
    expect(rows[0]).toEqual({ billingSituation: 'EXEMPT', nextDueOn: null, pausesOn: null });
  });

  it('recusa cobrança sem datas e pausa em loja isenta', async () => {
    await expect(subscription(', "billingSituation"', `, 'ACTIVE'`)).rejects.toThrow(
      'store_subscriptions_situation_check',
    );
    await expect(subscription(', "pausesOn"', `, '2027-01-15'`)).rejects.toThrow(
      'store_subscriptions_situation_check',
    );
  });

  it('duas gravações da mesma mensal deixam uma fatura só', async () => {
    const results = await Promise.allSettled([invoice(), invoice()]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    await invoice({ periodKey: '2027-02', dueOn: '2027-02-07' });
    ({ tenantId, storeId } = await createStore());
    await invoice();
  });

  it('fatura cancelada continua ocupando o mês; avulsas podem repetir', async () => {
    await invoice({ status: 'CANCELLED', cancelledAt: new Date() });
    await expect(invoice()).rejects.toThrow('store_invoices_storeId_periodKey_key');
    await invoice({ kind: 'EXTRA', periodKey: null });
    await invoice({ kind: 'EXTRA', periodKey: null });
  });

  it('recusa fatura incoerente', async () => {
    await expect(invoice({ amountCents: 0 })).rejects.toThrow('store_invoices_amount_check');
    await expect(invoice({ periodKey: null })).rejects.toThrow('store_invoices_period_check');
    await expect(invoice({ periodKey: '2027-13' })).rejects.toThrow('store_invoices_period_check');
    await expect(invoice({ status: 'PAID' })).rejects.toThrow('store_invoices_status_check');
    await expect(invoice({ externalProvider: 'X' })).rejects.toThrow(
      'store_invoices_external_payment_check',
    );
  });

  it('o mesmo pagamento externo não quita duas faturas', async () => {
    const external = { externalProvider: 'MERCADO_PAGO', externalPaymentId: randomUUID() };
    await invoice(external);
    await expect(invoice({ ...external, periodKey: '2027-02' })).rejects.toThrow(
      'store_invoices_externalProvider_externalPaymentId_key',
    );
  });

  it('não repete aviso nem liga histórico à fatura de outra loja', async () => {
    const invoiceId = await invoice();
    const event = (key: string | null, owner = { tenantId, storeId }) =>
      db.query(
        `INSERT INTO store_billing_events (id, "tenantId", "storeId", "invoiceId", type, "dedupeKey")
         VALUES ($1, $2, $3, $4, 'NOTICE', $5)`,
        [randomUUID(), owner.tenantId, owner.storeId, invoiceId, key],
      );
    await event(`due:${invoiceId}`);
    await expect(event(`due:${invoiceId}`)).rejects.toThrow('store_billing_events_dedupeKey_key');
    await expect(event(null, await createStore())).rejects.toThrow('foreign key');
  });

  it('protege a loja que tem fatura (RESTRICT)', async () => {
    const { rows } = await db.query(
      `SELECT confdeltype FROM pg_constraint WHERE conname = 'store_invoices_storeId_tenantId_fkey'`,
    );
    expect(rows).toEqual([{ confdeltype: 'r' }]);
  });
});
