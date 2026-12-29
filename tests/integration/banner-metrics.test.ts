// @vitest-environment node
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { beforeAll, afterAll, beforeEach, it, expect, vi } from 'vitest';
import { saveTap, linkOrder, bannerMetrics, tapTag } from '@/server/repositories/banner-metrics';
import { POST } from '@/app/api/storefront/[storeSlug]/banner-events/route';
let db: PrismaClient, server: PGLiteSocketServer, memory: PGlite;
const scope = { tenantId: 'tenant', storeId: 'store' },
  token = crypto.randomUUID(),
  banner = crypto.randomUUID();
vi.mock('@/server/database/client', () => ({ getDb: () => db }));
vi.mock('@/server/queries/public-banners', () => ({
  previewMenuEnabled: () => true,
  eligibleMenuBannerTargets: async (
    _s: unknown,
    _i: unknown,
    _m: unknown,
    versions: Map<string, number>,
  ) => {
    versions.set(banner, 2);
    return [{ id: banner, kind: 'PRODUCT' }];
  },
}));
vi.mock('@/server/queries/public-store', () => ({
  getPublicStoreScopeBySlug: async () => ({ id: scope.storeId, tenantId: scope.tenantId }),
}));
vi.mock('@/server/services/store-availability.service', () => ({
  getPublicStoreAvailabilityInputForTenant: async () => ({}),
}));
vi.mock('@/server/rate-limit', () => ({
  getRateLimiter: () => ({ check: async () => ({ allowed: true }) }),
  RATE_LIMITS: { checkoutQuote: {} },
}));
beforeAll(async () => {
  memory = await PGlite.create();
  // Banco efêmero com esquema reduzido. Sem migrations e sem conexão externa.
  await memory.exec(`
 CREATE TYPE "OrderOrigin" AS ENUM('STOREFRONT','DINE_IN_QR','POS');
 CREATE TYPE "MenuBannerKind" AS ENUM('PRODUCT','OFFER','COUPON','NOTICE');
 CREATE TABLE store_banners(id text, "tenantId" text default 'tenant',"storeId" text default 'store',kind "MenuBannerKind",version int default 2,
 "isActive" boolean default true,"archivedAt" timestamp,"endsAt" timestamp default now()+interval '1 day',"productId" text default 'p',"couponId" text default 'c',"offerId" text default 'o');
 CREATE TABLE menu_banner_taps(id uuid primary key,"tenantId" text,"storeId" text,"bannerId" text,kind "MenuBannerKind","targetId" text,origin "OrderOrigin","createdAt" timestamp default now(),"orderId" text,unique("bannerId","orderId"));
 CREATE TABLE orders(id text,"tenantId" text default 'tenant',"storeId" text default 'store',"publicToken" text,"publicTokenExpiresAt" timestamp default now()+interval '1 day',origin "OrderOrigin" default 'STOREFRONT',"createdAt" timestamp default now(),"couponId" text default 'c',status text default 'DELIVERED',"paymentStatus" text default 'PAID');
 CREATE TABLE order_items("orderId" text,"productId" text, quantity int);
 CREATE TABLE order_price_adjustments("orderId" text,"adjustmentType" text,"sourceIdSnapshot" text,amount int,"tenantId" text default 'tenant',"storeId" text default 'store');
 INSERT INTO store_banners(id,kind) VALUES ('${banner}','PRODUCT'),('offer','OFFER'),('coupon','COUPON'),('notice','NOTICE');`);
  server = new PGLiteSocketServer({ db: memory, host: '127.0.0.1', port: 0 });
  await server.start();
  db = new PrismaClient({
    adapter: new PrismaPg({
      connectionString: 'postgresql://postgres@' + server.getServerConn() + '/postgres',
      max: 1,
    }),
  });
}, 30000);
afterAll(async () => {
  vi.unstubAllEnvs();
  await db?.$disconnect();
  await server?.stop();
  await memory?.close();
});
beforeEach(async () => {
  vi.stubEnv('MENU_BANNER_METRICS_READY', 'true');
  await memory.exec('TRUNCATE orders,menu_banner_taps,order_items,order_price_adjustments');
});
const tap = async (id: string = banner, table = false) => (await saveTap(scope, id, 2, table))!;
const order = () =>
  memory.exec(
    `INSERT INTO orders(id,"publicToken") VALUES ('one','${token}'); INSERT INTO order_items VALUES ('one','p',1),('one','p',1);`,
  );
const counts = async (id: string = banner) => (await bannerMetrics(scope))?.get(id);
it('conta dois toques e um pedido, sem duplicar por linha ou reenvio', async () => {
  const ids = [await tap(), await tap()];
  await order();
  await linkOrder(scope, ids, token);
  await linkOrder(scope, ids, token);
  expect(await counts()).toEqual({ taps: 2, orders: 1 });
  await memory.exec("UPDATE orders SET status='CANCELLED'");
  expect(await counts()).toEqual({ taps: 2, orders: 0 });
  await memory.exec(`UPDATE orders SET status='DELIVERED',"paymentStatus"='PENDING'`);
  expect((await counts())?.orders).toBe(0);
  expect((await bannerMetrics({ ...scope, storeId: 'other' }))?.size).toBe(0);
});
it('exige o ajuste efetivo da oferta e do cupom e ignora aviso', async () => {
  const ids = [await tap('offer'), await tap('coupon'), await tap('notice')];
  await order();
  await memory.exec(
    `INSERT INTO order_price_adjustments VALUES ('one','PRODUCT_PROMOTION','other',100),('one','COUPON','c',0)`,
  );
  await linkOrder(scope, ids, token);
  expect((await counts('offer'))?.orders).toBe(0);
  expect((await counts('coupon'))?.orders).toBe(0);
  await memory.exec(
    `INSERT INTO order_price_adjustments VALUES ('one','PRODUCT_PROMOTION','o',100),('one','COUPON','c',200)`,
  );
  await linkOrder(scope, ids, token);
  expect((await counts('offer'))?.orders).toBe(1);
  expect((await counts('coupon'))?.orders).toBe(1);
  expect(await counts('notice')).toEqual({ taps: 1, orders: 0 });
});
it.each([
  `UPDATE orders SET origin='POS'`,
  `UPDATE orders SET "storeId"='other'`,
  `UPDATE orders SET "tenantId"='else'`,
  `UPDATE orders SET "createdAt"=now()-interval '1 minute'`,
  `UPDATE menu_banner_taps SET "createdAt"=now()-interval '31 minutes'`,
  `UPDATE order_items SET "productId"='other'`,
])('recusa atribuição inválida %s', async (sql) => {
  const id = await tap();
  await order();
  await memory.exec(sql);
  await linkOrder(scope, [id], token);
  expect((await counts())?.orders).toBe(0);
});
it('separa mesa e vitrine e rejeita versão desatualizada', async () => {
  expect(await saveTap(scope, banner, 1, false)).toBeNull();
  const id = await tap(banner, true);
  await order();
  await linkOrder(scope, [id], token);
  expect((await counts())?.orders).toBe(0);
  await memory.exec("UPDATE orders SET origin='DINE_IN_QR'");
  await linkOrder(scope, [id], token);
  expect((await counts())?.orders).toBe(1);
});
it('rota só aceita destino elegível, sem campos pessoais, com a chave habilitada', async () => {
  const body = { type: 'tap', table: false, tag: tapTag(banner, 2), bannerId: banner };
  const post = (extra: object) =>
    POST(
      new Request('http://localhost', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...body, ...extra }),
      }),
      { params: Promise.resolve({ storeSlug: 'store' }) },
    );
  for (const invalid of [
    { phone: '123' },
    { tag: tapTag(banner, 1) },
    { bannerId: crypto.randomUUID() },
    { extra: 'x'.repeat(1024) },
  ])
    expect((await post(invalid)).status).toBe(204);
  const { receipt } = (await (await post({})).json()) as { receipt: string };
  expect(receipt).toBeTruthy();
  expect((await counts())?.taps).toBe(1);
  vi.stubEnv('MENU_BANNER_METRICS_READY', 'false');
  expect((await post({})).status).toBe(204);
  expect(await bannerMetrics(scope)).toBeNull();
});
