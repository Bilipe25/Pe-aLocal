import { describe, expect, it, vi } from 'vitest';

vi.mock('@/server/database/client', () => ({ getDb: vi.fn() }));

import { buildPosCustomerSearchSql } from '@/server/services/pos-order.service';

const KEYWORDS = ['WITH', 'SELECT', 'FROM', 'JOIN', 'WHERE', 'GROUP BY', 'ORDER BY', 'LIMIT'];

/**
 * Lê as cláusulas de cada nível de parênteses e confere a ordem que o
 * PostgreSQL exige (FROM → JOIN → WHERE → GROUP BY → ORDER BY → LIMIT).
 * Foi um `LEFT JOIN` depois do `WHERE` que quebrou a busca do PDV.
 */
function clauseOrderErrors(sql: string) {
  const text = sql.replace(/'[^']*'/gu, "''").replace(/"[^"]*"/gu, '""');
  const rank: Record<string, number> = {
    FROM: 1,
    JOIN: 2,
    WHERE: 3,
    'GROUP BY': 4,
    'ORDER BY': 5,
    LIMIT: 6,
  };
  const stack: number[] = [0];
  const errors: string[] = [];
  const pattern = /\(|\)|\b(GROUP BY|ORDER BY|WITH|SELECT|FROM|JOIN|WHERE|LIMIT)\b/giu;
  for (const match of text.matchAll(pattern)) {
    const token = match[0].toUpperCase().replace(/\s+/gu, ' ');
    if (token === '(') {
      stack.push(0);
      continue;
    }
    if (token === ')') {
      stack.pop();
      continue;
    }
    if (!KEYWORDS.includes(token)) continue;
    if (token === 'SELECT' || token === 'WITH') {
      stack[stack.length - 1] = 0;
      continue;
    }
    const current = stack[stack.length - 1] ?? 0;
    const next = rank[token] ?? 0;
    if (next < current) errors.push(`${token} depois de uma cláusula posterior`);
    // FILTER (WHERE …) e OVER (…) ficam em parênteses próprios; JOIN pode repetir.
    stack[stack.length - 1] = Math.max(current, next);
  }
  return errors;
}

describe('busca de clientes do PDV', () => {
  const query = buildPosCustomerSearchSql({
    tenantId: 'tenant-1',
    storeId: 'store-1',
    term: 'ana',
    phoneNormalized: '',
  });

  it('monta as cláusulas na ordem aceita pelo PostgreSQL', () => {
    expect(clauseOrderErrors(query.sql)).toEqual([]);
  });

  it('o verificador pega um JOIN depois do WHERE', () => {
    expect(
      clauseOrderErrors('SELECT a FROM t WHERE a = 1 LEFT JOIN u ON u.id = t.id LIMIT 5'),
    ).toEqual(['JOIN depois de uma cláusula posterior']);
  });

  it('filtra pela loja e trata % e _ digitados como texto', () => {
    const special = buildPosCustomerSearchSql({
      tenantId: 'tenant-1',
      storeId: 'store-1',
      term: '50%_off',
      phoneNormalized: '',
    });
    expect(special.values).toContain('50\\%\\_off%');
    expect(special.values).toContain('store-1');
    expect(special.sql).toContain("ESCAPE '\\'");
  });
});
