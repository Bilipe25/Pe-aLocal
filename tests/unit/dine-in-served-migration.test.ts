import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

function migration(name: string) {
  return readFileSync(join(process.cwd(), 'prisma/migrations', name, 'migration.sql'), 'utf8');
}

function constraint(sql: string) {
  const start = sql.indexOf('ADD CONSTRAINT');
  return sql.slice(start, sql.indexOf(') NOT VALID;', start)).replace(/\s+/gu, ' ');
}

describe('migration que permite servir antes de receber', () => {
  const current = migration('20261226120000_dine_in_served_before_payment');

  it('troca só a regra de pedido servido e preserva todas as outras', () => {
    const previous = constraint(migration('20260821210000_pos_order_shape'));
    expect(constraint(current)).toBe(
      previous.replace(
        `("status" <> 'DELIVERED' OR "paymentStatus" = 'PAID')`,
        `("status" <> 'DELIVERED' OR "paymentStatus" <> 'CANCELLED')`,
      ),
    );
    expect(constraint(current)).not.toBe(previous);
  });

  it('usa transação, limites de espera e valida as linhas existentes', () => {
    expect(current.trimStart()).toMatch(/^BEGIN;/u);
    expect(current).toContain("SET LOCAL lock_timeout = '5s'");
    expect(current).toContain('DROP CONSTRAINT "orders_dine_in_shape_check"');
    expect(current).toContain('VALIDATE CONSTRAINT "orders_dine_in_shape_check"');
    expect(current).toMatch(/^COMMIT;/mu);
  });
});
