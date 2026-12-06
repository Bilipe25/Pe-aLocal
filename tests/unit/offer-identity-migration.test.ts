import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
const sql = readFileSync(
  'prisma/migrations/20260910173701_offer_verified_identity/migration.sql',
  'utf8',
);
describe('migration aditiva de identidade nas ofertas', () => {
  it('preserva o histórico e não atribui compras por telefone', () => {
    expect(sql).toContain('ADD COLUMN "consumerIdentityId" TEXT');
    expect(sql).toContain('ON DELETE RESTRICT');
    expect(sql).not.toMatch(/UPDATE\s+"store_offer_usages"|DROP\s+(TABLE|COLUMN)|DELETE\s+FROM/i);
  });
  it('indexa a consulta privada e mantém RLS e revogações', () => {
    expect(sql).toContain('"tenantId", "storeId", "offerId", "consumerIdentityId", "status"');
    expect(sql).toContain('ENABLE ROW LEVEL SECURITY');
    expect(sql).toContain('FROM anon');
    expect(sql).toContain('FROM authenticated');
  });
});
