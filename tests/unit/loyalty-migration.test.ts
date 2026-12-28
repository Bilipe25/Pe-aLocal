import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const migration = readFileSync(
  resolve('prisma/migrations/20260827120000_loyalty_v1/migration.sql'),
  'utf8',
);
const v2Migration = readFileSync(
  resolve('prisma/migrations/20260827160000_loyalty_v2_advanced_rewards/migration.sql'),
  'utf8',
);

const reversalMigration = readFileSync(
  resolve('prisma/migrations/20270110120000_loyalty_refund_reversal/migration.sql'),
  'utf8',
);

describe('migration do estorno por reembolso', () => {
  it('só acrescenta, sem mexer nas tabelas atuais', () => {
    const altered = [...reversalMigration.matchAll(/ALTER TABLE "([^"]+)"/g)].map(
      ([, name]) => name,
    );
    expect(new Set(altered)).toEqual(new Set(['loyalty_contribution_reversals']));
    expect(reversalMigration).not.toMatch(/^\s*(DROP|UPDATE|DELETE|INSERT|TRUNCATE)\b/im);
  });

  it('protege o registro contra acesso direto, repetição e alteração', () => {
    expect(reversalMigration).toContain('ENABLE ROW LEVEL SECURITY');
    expect(reversalMigration).toContain('CREATE UNIQUE INDEX "loyalty_reversals_contribution_key"');
    expect(reversalMigration).toContain('BEFORE UPDATE OR DELETE');
  });
});

describe('migration do valor mínimo para ganhar ponto', () => {
  it('só acrescenta colunas que começam desligadas', () => {
    const sql = readFileSync(
      resolve('prisma/migrations/20270111120000_loyalty_minimum_to_earn/migration.sql'),
      'utf8',
    );
    expect(sql.match(/ADD COLUMN "minimumEarningValue" INTEGER NOT NULL DEFAULT 0/g)).toHaveLength(
      2,
    );
    expect(sql).not.toMatch(/\b(DROP|UPDATE|DELETE|INSERT|TRUNCATE)\b/i);
  });
});

describe('migration da Fidelidade V1', () => {
  it('mantém a capability desligada por padrão', () => {
    expect(migration).toContain('ADD COLUMN "loyaltyEnabled" BOOLEAN NOT NULL DEFAULT false');
  });

  it('impede contribuição duplicada e dois programas ou ciclos ativos', () => {
    expect(migration).toContain(
      'CREATE UNIQUE INDEX "loyalty_contributions_order_tenant_store_key"',
    );
    expect(migration).toContain('CREATE UNIQUE INDEX "loyalty_programs_one_active_per_store"');
    expect(migration).toContain('CREATE UNIQUE INDEX "loyalty_cycles_one_active_per_consumer"');
  });

  it('protege as tabelas privadas no schema público', () => {
    for (const table of [
      'loyalty_programs',
      'loyalty_cycles',
      'loyalty_contributions',
      'loyalty_rewards',
    ]) {
      expect(migration).toContain(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY`);
    }
    expect(migration).toContain('FROM PUBLIC, anon, authenticated');
  });

  it('escopa relações comerciais por tenant e loja', () => {
    expect(migration).toContain(
      'FOREIGN KEY ("orderId", "tenantId", "storeId") REFERENCES "orders"',
    );
    expect(migration).toContain(
      'FOREIGN KEY ("programId", "tenantId", "storeId") REFERENCES "loyalty_programs"',
    );
    expect(migration).toContain(
      'FOREIGN KEY ("cycleId", "tenantId", "storeId") REFERENCES "loyalty_cycles"',
    );
  });
});

describe('migration da Fidelidade V2', () => {
  it('mantém a capability avançada desligada por padrão e preserva o tipo V1', () => {
    expect(v2Migration).toContain(
      'ADD COLUMN "loyaltyAdvancedRewardsEnabled" BOOLEAN NOT NULL DEFAULT false',
    );
    expect(v2Migration).toContain(
      '"rewardType" "LoyaltyRewardType" NOT NULL DEFAULT \'FIXED_DISCOUNT\'',
    );
  });

  it('protege coerência, validade e expiração no banco', () => {
    expect(v2Migration).toContain('loyalty_program_reward_configuration_check');
    expect(v2Migration).toContain('"validityDays" IN (30, 60, 90)');
    expect(v2Migration).toContain('loyalty_reward_expiry_state_check');
  });

  it('adiciona somente os índices usados pelas consultas de disponibilidade', () => {
    expect(v2Migration).toContain('loyalty_rewards_consumer_status_expiry_idx');
    expect(v2Migration).toContain('loyalty_rewards_available_expiry_idx');
    expect(v2Migration).toContain('WHERE "status" = \'AVAILABLE\'');
  });

  it('registra eventos de fidelidade no outbox existente', () => {
    expect(v2Migration).toContain("ADD VALUE 'LOYALTY_REWARD_EARNED'");
    expect(v2Migration).toContain("ADD VALUE 'LOYALTY_REWARD_EXPIRING'");
    expect(v2Migration).toContain("ADD VALUE 'LOYALTY_REWARD_REDEEMED'");
  });
});

describe('migration do prêmio no balcão', () => {
  it('só acrescenta a opção, desligada para todas as lojas', () => {
    const counter = readFileSync(
      resolve('prisma/migrations/20270112120000_loyalty_counter_redemption/migration.sql'),
      'utf8',
    );
    expect(counter).toContain(
      'ADD COLUMN "counterRedemptionEnabled" BOOLEAN NOT NULL DEFAULT false',
    );
    expect(counter).not.toMatch(/DROP|UPDATE|DELETE/);
  });
});

describe('migration dos pedidos na mesa', () => {
  it('só acrescenta a opção, desligada para todas as lojas', () => {
    const table = readFileSync(
      resolve('prisma/migrations/20270113120000_loyalty_dine_in_earning/migration.sql'),
      'utf8',
    );
    expect(table).toContain('ADD COLUMN "dineInEarningEnabled" BOOLEAN NOT NULL DEFAULT false');
    expect(table).not.toMatch(/DROP|UPDATE|DELETE/);
  });
});
