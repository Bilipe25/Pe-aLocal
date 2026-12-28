// @vitest-environment node
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const sql = readFileSync(
  'prisma/migrations/20270104120000_menu_banners/migration.sql',
  'utf8',
).replace(/--.*$/gm, '');
it('mantém a migration aditiva e preserva o formato anterior', () => {
  expect(sql).not.toMatch(
    /\b(DROP|TRUNCATE|INSERT INTO|UPDATE\s+"|DELETE FROM|ALTER COLUMN|RENAME)\b/i,
  );
  expect(sql).toContain('ADD COLUMN "kind" "MenuBannerKind",');
  expect(sql).toContain('ADD COLUMN "isPublic" BOOLEAN NOT NULL DEFAULT false');
});
it.each([
  ['offerId', 'store_offers'],
  ['productId', 'products'],
  ['couponId', 'coupons'],
])('exige escopo composto para %s e preserva banner após exclusão', (key, table) => {
  const query = sql.replace(/\s+/g, ' ');
  expect(query).toContain(
    'FOREIGN KEY ("' +
      key +
      '", "targetTenantId", "targetStoreId") REFERENCES "' +
      table +
      '" ("id", "tenantId", "storeId") ON DELETE SET NULL',
  );
  expect(sql).toContain('"targetTenantId" IS NOT DISTINCT FROM "tenantId"');
  expect(sql).toContain('"targetStoreId" IS NOT DISTINCT FROM "storeId"');
});
