import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const sql = readFileSync(
  resolve('prisma/migrations/20261227120000_order_auto_printing/migration.sql'),
  'utf8',
);

describe('migration da impressão automática', () => {
  it('impede duas impressões da mesma via e protege as tabelas', () => {
    expect(sql).toContain('UNIQUE INDEX "order_print_jobs_orderId_copy_key"');
    expect(sql).toContain('REFERENCES "orders"("id", "tenantId", "storeId")');
    for (const table of ['store_print_settings', 'order_print_jobs']) {
      expect(sql).toContain(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY`);
    }
    expect(sql).not.toMatch(/DROP\s+(TABLE|COLUMN)/i);
  });
});
