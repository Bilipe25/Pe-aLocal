import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

const repository = readFileSync(
  join(process.cwd(), 'src/server/repositories/reports.repository.ts'),
  'utf8',
);

const sales = readFileSync(
  join(process.cwd(), 'src/server/repositories/store-sales.repository.ts'),
  'utf8',
);

describe('isolamento das consultas de relatórios V2', () => {
  it('ancora agregações no tenant, na loja e no momento do pedido', () => {
    // O filtro mora em um lugar só; cada consulta de pedidos passa por ele.
    expect(sales).toContain('orders."tenantId" = ${tenantId}');
    expect(sales).toContain('orders."storeId" = ${storeId}');
    expect(repository.match(/WHERE \$\{placedIn\(scope\)\}/g)?.length).toBeGreaterThanOrEqual(5);
    expect(repository.match(/FROM "orders" AS orders/g)?.length).toBe(
      repository.match(/WHERE \$\{placedIn\(scope\)\}/g)?.length,
    );
    expect(repository).toContain('GROUP BY 1');
    expect(repository).not.toContain('GROUP BY ${bucket}');
  });

  it('a regra do que é venda não se repete nas consultas', () => {
    expect(repository).toContain('${IS_SALE}');
    expect(repository).not.toMatch(/"status" (?:=|<>|NOT IN)|"paymentStatus" (?:=|<>)/);
  });

  it('não projeta dados pessoais', () => {
    expect(repository).not.toMatch(
      /customerName|customerPhone|deliveryAddress|deliveryStreet|notes/,
    );
    expect(repository).toContain('SUM("quantity")');
    expect(repository).toContain('ARRAY_AGG');
    expect(repository).toContain('ORDER BY ("period" = \'current\') DESC');
    expect(repository).not.toMatch(/products\."active"|products\."deletedAt"/);
    expect(repository).toContain('COUNT(DISTINCT alerts."orderId")');
    expect(repository).toContain('orders."tenantId" = alerts."tenantId"');
    expect(repository).toContain('orders."storeId" = alerts."storeId"');
  });
});
