// @vitest-environment node
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { assertOfferUsageAvailable } from '@/server/services/offer-usage.service';

// Opt-in only. Never fall back to DATABASE_URL/.env.local or a remote database.
const connection = process.env.OFFERS_TEST_DATABASE_URL;
const schema = `offers_test_${randomUUID().replaceAll('-', '')}`;
const scope = { tenantId: 'tenant-test', storeId: 'store-test' };
let pool: Pool;
let db: PrismaClient;
let created = false;

describe.skipIf(!connection)('cotas em PostgreSQL real — banco local descartável', () => {
  beforeAll(async () => {
    const url = new URL(connection!);
    if (
      !['postgres:', 'postgresql:'].includes(url.protocol) ||
      !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
      !/^\/[a-z0-9_]+_test$/.test(url.pathname) ||
      url.search ||
      !/^offers_test_[a-f0-9]{32}$/.test(schema)
    ) {
      throw new Error('Use somente PostgreSQL local, banco com sufixo _test e URL sem parâmetros.');
    }
    pool = new Pool({
      host: url.hostname.replace(/^\[|\]$/g, ''),
      port: Number(url.port || 5432),
      user: decodeURIComponent(url.username),
      password: decodeURIComponent(url.password),
      database: url.pathname.slice(1),
      options: `-c search_path=${schema}`,
      max: 8,
      connectionTimeoutMillis: 5000,
    });
    await pool.query(`CREATE SCHEMA "${schema}"`);
    created = true;
    await pool.query(`CREATE TYPE "${schema}"."StoreOfferUsageStatus" AS ENUM ('RESERVED','CONSUMED','RELEASED','EXPIRED');
      CREATE TABLE "${schema}".consumer_identities (id TEXT PRIMARY KEY);
      CREATE TABLE "${schema}".store_offers (id TEXT PRIMARY KEY, "tenantId" TEXT, "storeId" TEXT);
      CREATE TABLE "${schema}".store_offer_usages (
        id TEXT PRIMARY KEY, "tenantId" TEXT NOT NULL, "storeId" TEXT NOT NULL, "offerId" TEXT NOT NULL, "orderId" TEXT NOT NULL,
        "customerId" TEXT, status "${schema}"."StoreOfferUsageStatus" NOT NULL DEFAULT 'RESERVED',
        "applicationCount" INTEGER NOT NULL DEFAULT 1, "discountAmount" INTEGER NOT NULL,
        "expiresAt" TIMESTAMP(3), "consumedAt" TIMESTAMP(3), "releasedAt" TIMESTAMP(3),
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
        UNIQUE ("offerId", "orderId"));
      INSERT INTO "${schema}".consumer_identities VALUES ('verified-a'), ('verified-b');`);
    // Actual migration, not a hand-written replacement of its identity column/constraint/index.
    await pool.query(
      readFileSync(
        'prisma/migrations/20260910173701_offer_verified_identity/migration.sql',
        'utf8',
      ),
    );
    db = new PrismaClient({ adapter: new PrismaPg(pool, { schema }) });
  }, 15000);
  afterAll(async () => {
    if (db) await db.$disconnect();
    if (created && /^offers_test_[a-f0-9]{32}$/.test(schema))
      await pool.query(`DROP SCHEMA "${schema}" CASCADE`);
    if (pool) await pool.end();
  });

  async function reserve(
    offer: { id: string; maxTotalUses: number; maxUsesPerCustomer: number },
    identity: string,
    orderId: string,
    rollback = false,
  ) {
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        return await db.$transaction(
          async (tx) => {
            const existing = await tx.storeOfferUsage.findUnique({
              where: { offerId_orderId: { offerId: offer.id, orderId } },
            });
            if (existing) return existing;
            await assertOfferUsageAvailable(tx, scope, [offer], identity);
            const usage = await tx.storeOfferUsage.create({
              data: {
                ...scope,
                offerId: offer.id,
                orderId,
                consumerIdentityId: identity,
                discountAmount: 100,
                applicationCount: 1,
                status: 'RESERVED',
              },
            });
            if (rollback) throw new Error('rollback-test');
            return usage;
          },
          { isolationLevel: 'Serializable' },
        );
      } catch (error) {
        if (
          attempt < 4 &&
          typeof error === 'object' &&
          error &&
          'code' in error &&
          error.code === 'P2034'
        )
          continue;
        throw error;
      }
    }
    throw new Error('Retry exhausted');
  }

  it('serializa pedidos concorrentes, preserva retry e não consome rollback', async () => {
    const offer = { id: randomUUID(), maxUsesPerCustomer: 1, maxTotalUses: 2 };
    await pool.query('INSERT INTO store_offers VALUES ($1,$2,$3)', [
      offer.id,
      scope.tenantId,
      scope.storeId,
    ]);
    await expect(reserve(offer, 'verified-a', randomUUID(), true)).rejects.toThrow('rollback-test');
    expect(await db.storeOfferUsage.count({ where: { offerId: offer.id } })).toBe(0);
    const attempts = await Promise.allSettled(
      Array.from({ length: 4 }, () => reserve(offer, 'verified-a', randomUUID())),
    );
    const successes = attempts.filter((attempt) => attempt.status === 'fulfilled');
    expect(successes).toHaveLength(1);
    const saved = successes[0].value;
    expect((await reserve(offer, 'verified-a', saved.orderId)).id).toBe(saved.id);
    expect(await db.storeOfferUsage.count({ where: { offerId: offer.id } })).toBe(1);
    const release = () =>
      db.storeOfferUsage.updateMany({
        where: { orderId: saved.orderId, status: 'RESERVED' },
        data: { status: 'RELEASED', releasedAt: new Date() },
      });
    expect((await release()).count).toBe(1);
    expect((await release()).count).toBe(0);
    const replacement = await reserve(offer, 'verified-a', randomUUID());
    await db.storeOfferUsage.updateMany({
      where: { id: replacement.id, status: 'RESERVED' },
      data: { status: 'CONSUMED', consumedAt: new Date() },
    });
    await expect(reserve(offer, 'verified-a', randomUUID())).rejects.toMatchObject({
      statusCode: 409,
    });
  }, 30000);

  it('preserva a última cota global entre identidades diferentes', async () => {
    const offer = { id: randomUUID(), maxUsesPerCustomer: 1, maxTotalUses: 1 };
    await pool.query('INSERT INTO store_offers VALUES ($1,$2,$3)', [
      offer.id,
      scope.tenantId,
      scope.storeId,
    ]);
    const attempts = await Promise.allSettled(
      ['verified-a', 'verified-b'].map((identity) => reserve(offer, identity, randomUUID())),
    );
    expect(attempts.filter((attempt) => attempt.status === 'fulfilled')).toHaveLength(1);
    expect(await db.storeOfferUsage.count({ where: { offerId: offer.id } })).toBe(1);
  }, 30000);
});
