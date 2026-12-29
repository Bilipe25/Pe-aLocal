// @vitest-environment node
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { changeMenuBanner, listMenuBanners } from '@/server/services/menu-banner.service';
import { listPublicStoreBanners } from '@/server/repositories/store-banner.repository';
import {
  defaultTenantAccess,
  hasTenantPermission,
  Permission,
  type TenantRole,
} from '@/server/permissions';
import { AuthorizationError } from '@/server/errors';

const auth = vi.hoisted(() => vi.fn());
vi.mock('@/server/services/store-context.service', () => ({ requireActiveStoreContext: auth }));
vi.mock('@/server/database/client', () => ({ getDb: () => db }));
vi.mock('@/server/services/store-availability.service', () => ({
  getPublicStoreAvailabilityInputForTenant: async () => ({
    tenantStatus: 'ACTIVE',
    storeStatus: 'CLOSED',
    isActive: true,
    isReady: true,
    timeZone: 'America/Sao_Paulo',
    openingHours: [],
    scheduleExceptions: [],
  }),
}));
const tenantId = randomUUID(),
  storeId = randomUUID(),
  other = randomUUID(),
  productId = randomUUID();
let memory: PGlite, server: PGLiteSocketServer, db: PrismaClient;
let role: TenantRole = 'OWNER';
let queries = 0;
const end = new Date(Date.now() + 86400000).toISOString();
const notice = {
  action: 'SAVE',
  target: { kind: 'NOTICE', title: 'Horário', subtitle: 'Hoje até as 21h' },
  endsAt: end,
  isActive: true,
};
const save = (command: unknown = notice) => changeMenuBanner(storeId, command).then((r) => r.id);
const list = () => listMenuBanners(storeId);

beforeAll(async () => {
  // Esquema mínimo e descartável, escrito à mão. Sem DATABASE_URL, migrations ou dados externos.
  memory = await PGlite.create();
  await memory.exec(`
    SET TIME ZONE 'UTC';
    CREATE TYPE "MenuBannerKind" AS ENUM('NOTICE','OFFER','PRODUCT','COUPON');
    CREATE TYPE "CouponReservationStatus" AS ENUM('ACTIVE');
    CREATE TYPE "AuditAction" AS ENUM('BANNER_CREATED','BANNER_DELETED','BANNER_UPDATED');
    CREATE TYPE "StoreAssetStatus" AS ENUM('ACTIVE');
    CREATE TYPE "BannerDestinationType" AS ENUM('NONE');
    CREATE TABLE store_entitlements(id text,"tenantId" text,"storeId" text,"maxAssetCount" int,
      "maxAssetStorageBytes" int,"maxBanners" int,"scheduledBannersEnabled" bool,
      "onlinePaymentsEnabled" bool,"operationalSlaEnabled" bool,"operationalSlaEnabledAt" timestamp,
      "kdsEnabled" bool,"advancedReportsEnabled" bool,"orderPrintingEnabled" bool,
      "dineInQrEnabled" bool,"combosPromotionsEnabled" bool,"posEnabled" bool,"consumerIdentityEnabled" bool,
      "consumerConvenienceV2Enabled" bool,"loyaltyEnabled" bool,"loyaltyAdvancedRewardsEnabled" bool,"customerRelationshipEnabled" bool);
    CREATE TABLE store_banners(id text primary key,"tenantId" text,"storeId" text,"kind" "MenuBannerKind",version int default 0,
      title text CHECK(title <> 'Falha simulada'),subtitle text,"badgeText" text,"targetTenantId" text,"targetStoreId" text,"productId" text,
      "offerId" text,"couponId" text,"assetId" text,"buttonText" text,"destinationType" "BannerDestinationType" default 'NONE',
      "destinationValue" text,"isActive" bool,priority int default 0,"archivedAt" timestamp,"startsAt" timestamp,
      "endsAt" timestamp,"createdAt" timestamp default now(),"updatedAt" timestamp);
    CREATE TABLE store_assets(id text,"assetType" text,status "StoreAssetStatus","deletedAt" timestamp,"altText" text,"tenantId" text,"storeId" text);
    CREATE TABLE audit_logs(id text,"tenantId" text,"storeId" text,"userId" text,action "AuditAction",entity text,"entityId" text,metadata jsonb,"createdAt" timestamp default now());
    CREATE TABLE products(id text,"tenantId" text,"storeId" text,"categoryId" text,"isAvailable" bool,"isSoldOut" bool,"basePrice" int,"archivedAt" timestamp);
    CREATE TABLE categories(id text,"tenantId" text,"storeId" text,"isActive" bool,"archivedAt" timestamp,
      "availableWeekdays" text[],"availableStartMinute" int,"availableEndMinuteExclusive" int);
    CREATE TYPE "CouponType" AS ENUM('PERCENTAGE','FIXED');
    CREATE TABLE coupons(id text,"tenantId" text,"storeId" text,"isActive" bool,"isPublic" bool,"startsAt" timestamp,
      "expiresAt" timestamp,"maxUsages" int,"usageCount" int,"minOrderValue" int,code text default 'PUBLICO',type "CouponType" default 'PERCENTAGE',value int default 10,"maxDiscount" int);
    CREATE TABLE coupon_reservations(id text,"orderId" text,"couponId" text,status "CouponReservationStatus","expiresAt" timestamp);
    CREATE TYPE "StoreOfferUsageStatus" AS ENUM('RESERVED','CONSUMED','RELEASED');
    CREATE TABLE store_offers(id text,"tenantId" text,"storeId" text,kind text,"isActive" bool,
      "archivedAt" timestamp, modalities text[], "startsOn" date, "endsOnExclusive" date,weekdays text[],
      "startMinute" int,"endMinuteExclusive" int,"maxTotalUses" int,"maxUsesPerCustomer" int);
    CREATE TABLE store_offer_product_prices("offerId" text,"tenantId" text,"storeId" text,"productId" text,"fixedPrice" int);
    CREATE TABLE store_offer_usages(id text,"offerId" text,"tenantId" text,"storeId" text,status "StoreOfferUsageStatus");
    CREATE TABLE orders(id text,"tenantId" text,"storeId" text);
    INSERT INTO store_entitlements(id,"tenantId","storeId","maxBanners","combosPromotionsEnabled")
      VALUES ('e','${tenantId}','${storeId}',5,true);
    INSERT INTO categories VALUES ('cat','${tenantId}','${storeId}',true,null,'{}',null,null);
    INSERT INTO products VALUES ('${productId}','${tenantId}','${storeId}','cat',true,false,2000,null);
  `);
  server = new PGLiteSocketServer({ db: memory, host: '127.0.0.1', port: 0 });
  await server.start();
  const client = new PrismaClient({
    adapter: new PrismaPg({
      connectionString: 'postgresql://postgres@' + server.getServerConn() + '/postgres',
      max: 1,
    }),
    log: [{ emit: 'event', level: 'query' }],
  });
  db = client;
  client.$on('query', (event) => {
    if (event.query.trim().startsWith('SELECT')) queries++;
  });
}, 30000);
beforeEach(async () => {
  vi.stubEnv('MENU_BANNERS_SCHEMA_READY', 'true');
  role = 'OWNER';
  auth.mockImplementation(async (permission, expected) => {
    if (expected !== storeId || !hasTenantPermission(defaultTenantAccess(role), permission))
      throw new AuthorizationError();
    return {
      session: { tenantId, userId: 'owner' },
      store: {
        id: storeId,
        timeZone: 'America/Sao_Paulo',
        entitlement: { combosPromotionsEnabled: true },
      },
    };
  });
  await memory.exec(
    'TRUNCATE store_banners, audit_logs, coupons, coupon_reservations, store_offers, store_offer_product_prices, store_offer_usages; UPDATE store_entitlements SET "maxBanners"=5,"combosPromotionsEnabled"=true;',
  );
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await db?.$disconnect();
  await server?.stop();
  await memory?.close();
});

it('nega leitura e escrita ao atendente e exige permissão de ofertas', async () => {
  role = 'ATTENDANT';
  await expect(list()).rejects.toBeInstanceOf(AuthorizationError);
  await expect(save()).rejects.toBeInstanceOf(AuthorizationError);
  expect(auth).toHaveBeenCalledWith(Permission.VIEW_OFFERS, storeId);
  expect(auth).toHaveBeenCalledWith(Permission.MANAGE_OFFERS, storeId);
  role = 'MANAGER';
  await save();
  expect(await list()).toHaveLength(1);
});
it('não ativa o novo formato por padrão', async () => {
  vi.stubEnv('MENU_BANNERS_SCHEMA_READY', undefined);
  await expect(save()).rejects.toThrow('ainda não');
});
it('serializa o limite, substitui na mesma transação e rejeita versão antiga', async () => {
  const first = await save();
  await save();
  const attempts = await Promise.allSettled([save(), save()]);
  expect(attempts.filter((a) => a.status === 'fulfilled')).toHaveLength(1);
  await expect(save()).rejects.toThrow('três posições');
  const current = { id: first, version: 0 };
  await save({ ...notice, replace: current });
  await expect(save({ action: 'ARCHIVE', current })).rejects.toThrow('lista');
  const rows = await list();
  expect(rows.filter((r) => r.status.visible)).toHaveLength(3);
  expect(rows.find((r) => r.id === first)?.isActive).toBe(false);
  expect((await memory.query('SELECT * FROM audit_logs')).rows).toHaveLength(5);
  await save({ action: 'ARCHIVE', current: { ...current, version: 1 } });
  expect(await list()).toHaveLength(3);
});
it('isola duas lojas do mesmo estabelecimento e ignora o legado', async () => {
  const id = randomUUID();
  await memory.query(
    `INSERT INTO store_banners(id,"tenantId","storeId",kind,"isActive") VALUES ($1,$2,$3,'NOTICE',true),('old',$2,$4,null,true)`,
    [id, tenantId, other, storeId],
  );
  expect(await list()).toEqual([]);
  await expect(save({ action: 'DISABLE', current: { id, version: 0 } })).rejects.toThrow('lista');
  await expect(changeMenuBanner(other, notice)).rejects.toBeInstanceOf(AuthorizationError);
  await save();
  expect((await listPublicStoreBanners(tenantId, storeId, new Date())).map((b) => b.id)).toEqual([
    'old',
  ]);
});
it('consulta produtos em lote e preserva a posição temporariamente bloqueada', async () => {
  const command = { ...notice, target: { kind: 'PRODUCT', productId, badgeText: 'Novo' } };
  await save(command);
  queries = 0;
  await list();
  const one = queries;
  await save(command);
  await save(command);
  queries = 0;
  const rows = await list();
  expect(queries).toBe(one);
  expect(one).toBeGreaterThan(0);
  console.info('Consultas Prisma de banners com produto (1 e 3):', one, queries);
  expect(rows.every((row) => row.status.reason === 'Loja fechada' && row.status.reserved)).toBe(
    true,
  );
  await expect(save()).rejects.toThrow('três posições');
  await expect(
    save({ ...notice, target: { ...command.target, productId: randomUUID() } }),
  ).rejects.toThrow('Produto removido');
});
it('rejeita cupom privado, de outra loja, sem loja, vencido antes do banner ou esgotado', async () => {
  const id = randomUUID();
  const command = { ...notice, target: { kind: 'COUPON', couponId: id } };
  await memory.query(`INSERT INTO coupons VALUES ($1,$2,$3,true,false,null,null,1,0,500)`, [
    id,
    tenantId,
    storeId,
  ]);
  await expect(save(command)).rejects.toThrow('divulgação');
  await memory.query('UPDATE coupons SET "isPublic"=true, "storeId"=$1', [other]);
  await expect(save(command)).rejects.toThrow('divulgação');
  await memory.exec('UPDATE coupons SET "storeId"=null');
  await expect(save(command)).rejects.toThrow('divulgação');
  await memory.query(`UPDATE coupons SET "storeId"=$1,"expiresAt"=now()+interval '5 minutes'`, [
    storeId,
  ]);
  await expect(save(command)).rejects.toThrow('ultrapassar');
  await memory.exec('UPDATE coupons SET "expiresAt"=null,"usageCount"=1');
  await expect(save(command)).rejects.toThrow('esgotou');
  await memory.exec('UPDATE coupons SET "usageCount"=0');
  await memory.query(`INSERT INTO orders VALUES ('order-1',$1,$2)`, [tenantId, storeId]);
  await memory.query(
    `INSERT INTO coupon_reservations VALUES ('r','order-1',$1,'ACTIVE',now()+interval '5 minutes')`,
    [id],
  );
  await expect(save(command)).rejects.toThrow('esgotou');
  await memory.exec(`UPDATE coupon_reservations SET "expiresAt"=now()-interval '1 minute'`);
  await save(command);
});
it('reconfere o plano na trava e aplica o máximo de cadastros', async () => {
  await memory.exec('UPDATE store_entitlements SET "combosPromotionsEnabled"=false');
  await expect(save()).rejects.toThrow('habilitadas');
  await memory.exec('UPDATE store_entitlements SET "combosPromotionsEnabled"=true,"maxBanners"=1');
  await save({ ...notice, isActive: false });
  await expect(save()).rejects.toThrow('cadastrados');
});
it('desfaz a troca inteira quando a gravação do novo banner falha', async () => {
  const first = await save();
  await save();
  await save();
  await expect(
    save({
      ...notice,
      target: { ...notice.target, title: 'Falha simulada' },
      replace: { id: first, version: 0 },
    }),
  ).rejects.toThrow();
  expect((await list()).filter((row) => row.isActive)).toHaveLength(3);
  expect((await memory.query('SELECT * FROM audit_logs')).rows).toHaveLength(3);
});
it('inclui reservas no limite da oferta e valida o produto vinculado', async () => {
  const offerId = randomUUID();
  const command = { ...notice, target: { kind: 'OFFER', offerId } };
  await memory.query(
    `INSERT INTO store_offers VALUES ($1,$2,$3,'PRODUCT_FIXED_PRICE',true,null,'{}',null,null,'{}',null,null,1,null)`,
    [offerId, tenantId, storeId],
  );
  await memory.query('INSERT INTO store_offer_product_prices VALUES ($1,$2,$3,$4,1500)', [
    offerId,
    tenantId,
    storeId,
    productId,
  ]);
  await memory.query(`INSERT INTO store_offer_usages VALUES ('u',$1,$2,$3,'RESERVED')`, [
    offerId,
    tenantId,
    storeId,
  ]);
  await expect(save(command)).rejects.toThrow('esgotada');
  await memory.exec(`UPDATE store_offer_usages SET status='RELEASED'`);
  await save(command);
  await memory.exec('UPDATE store_offer_product_prices SET "fixedPrice"=2500');
  await expect(save(command)).rejects.toThrow('promocional');
});
it('registra a linha de base da consulta pública de banners em banco local', async () => {
  let baseline: number | undefined;
  for (const ready of ['false', 'true']) {
    vi.stubEnv('MENU_BANNERS_SCHEMA_READY', ready);
    const samples: number[] = [];
    for (let i = 0; i < 12; i++) {
      queries = 0;
      const start = performance.now();
      expect(await listPublicStoreBanners(tenantId, storeId, new Date())).toEqual([]);
      if (i >= 2) samples.push(performance.now() - start);
      baseline ??= queries;
      expect(queries).toBeGreaterThan(0);
      expect(queries).toBe(baseline);
    }
    console.info(
      'Filtro de legado',
      ready,
      queries,
      'consultas, mediana (ms)',
      ((samples.sort((a, b) => a - b)[4] + samples[5]) / 2).toFixed(2),
    );
  }
});
it('rejeita prazo vencido e edição com versão antiga, permite desligar e editar', async () => {
  await expect(save({ ...notice, endsAt: '2020-01-01T01:00:00Z' })).rejects.toThrow('futura');
  const id = await save();
  const current = { id, version: 0 };
  await save({ action: 'DISABLE', current });
  expect((await list())[0].status.reason).toBe('Desligado por você');
  await expect(save({ ...notice, current })).rejects.toThrow('lista');
  await save({ ...notice, current: { ...current, version: 1 } });
  expect((await list())[0]).toMatchObject({ version: 2, isActive: true });
});

it('filtra no servidor a lista para o cardápio e não envia campos administrativos', async () => {
  const { eligibleMenuBannerTargets } = await import('@/server/queries/public-banners');
  const id = await save();
  await save({ ...notice, isActive: false });
  const scope = { tenantId, storeId };
  const input = {
    tenantStatus: 'ACTIVE' as const,
    storeStatus: 'CLOSED' as const,
    isActive: true,
    isReady: true,
    timeZone: 'America/Sao_Paulo',
    openingHours: [],
    scheduleExceptions: [],
  };
  const visible = await eligibleMenuBannerTargets(scope, input, 'DINE_IN');
  expect(visible.map((row) => row.id)).toEqual([id]);
  expect(visible[0]).not.toHaveProperty('tenantId');
  expect(visible[0]).not.toHaveProperty('version');
  expect(await eligibleMenuBannerTargets({ ...scope, storeId: other }, input)).toEqual([]);
  vi.stubEnv('MENU_BANNERS_SCHEMA_READY', undefined);
  queries = 0;
  expect(await eligibleMenuBannerTargets(scope, input)).toEqual([]);
  expect(queries).toBe(0);
});

it('bloqueia a produção e consulta em lote na prévia do cardápio', async () => {
  const { menuBatch } = await import('@/server/queries/public-banners');
  const input = {
    tenantStatus: 'ACTIVE' as const,
    storeStatus: 'CLOSED' as const,
    isActive: true,
    isReady: true,
    timeZone: 'America/Sao_Paulo',
    openingHours: [],
    scheduleExceptions: [],
  };
  const read = () => menuBatch({ id: storeId, tenantId }, [], [], false, input);
  await save();
  vi.stubEnv('MENU_BANNERS_PREVIEW', 'true');
  vi.stubEnv('APP_ENV', 'production');
  vi.stubEnv('NODE_ENV', 'production');
  queries = 0;
  expect(await read()).toBeUndefined();
  expect(queries).toBe(0);
  vi.stubEnv('APP_ENV', 'staging');
  expect((await read())?.cards).toHaveLength(1);
  vi.stubEnv('APP_ENV', 'test');
  vi.stubEnv('NODE_ENV', 'test');
  queries = 0;
  expect((await read())?.cards).toHaveLength(1);
  const one = queries;
  expect(one).toBeGreaterThan(0);
  await save();
  await save();
  queries = 0;
  expect((await read())?.cards).toHaveLength(3);
  expect(queries).toBe(one);
  console.info('SELECTs adicionais para 1 e 3 avisos', one, queries);
  vi.stubEnv('MENU_BANNER_METRICS_READY', 'true');
  try {
    queries = 0;
    const tracked = await read();
    expect(tracked?.cards).toHaveLength(3);
    for (const card of tracked?.cards ?? []) {
      expect(card.metricsTag).toMatch(/^[a-f0-9]{64}$/);
      expect(card).not.toHaveProperty('version');
    }
    expect(queries).toBe(one);
    console.info('SELECTs com contagem habilitada', queries);
    // Alternar as medições para diluir o efeito de aquecimento do banco local.
    const times = { on: [] as number[], off: [] as number[] };
    for (let i = 0; i < 24; i++) {
      const enabled = i % 2 === 0;
      vi.stubEnv('MENU_BANNER_METRICS_READY', String(enabled));
      queries = 0;
      const start = performance.now();
      const batch = await read();
      const elapsed = performance.now() - start;
      expect(queries).toBe(one);
      expect(!!batch?.cards[0]?.metricsTag).toBe(enabled);
      if (i >= 4) times[enabled ? 'on' : 'off'].push(elapsed);
    }
    for (const [mode, samples] of Object.entries(times)) {
      samples.sort((a, b) => a - b);
      console.info(
        '3 avisos, contagem',
        mode,
        queries,
        'SELECTs, mediana (ms)',
        ((samples[4] + samples[5]) / 2).toFixed(2),
      );
    }
  } finally {
    vi.stubEnv('MENU_BANNER_METRICS_READY', undefined);
  }
});

it('move para cima e para baixo, recusa vizinho de outra loja e edição antiga', async () => {
  const a = await save(),
    b = await save(),
    c = await save();
  const before = await list();
  const ref = (id: string) => ({ id, version: before.find((r) => r.id === id)!.version });
  const move = { action: 'MOVE', current: ref(b), neighbor: ref(a), direction: 'UP' };
  await expect(save({ ...move, neighbor: { ...ref(a), id: other } })).rejects.toThrow();
  await save(move);
  expect((await list()).map((r) => r.id)).toEqual([b, a, c]);
  await expect(save(move)).rejects.toThrow('lista');
  const after = await list();
  await save({
    ...move,
    current: { id: b, version: after[0].version },
    neighbor: { id: a, version: after[1].version },
    direction: 'DOWN',
  });
  expect((await list()).map((r) => r.id)).toEqual([a, b, c]);
});
it('arquiva sem excluir a linha e sem aceitar alterações posteriores', async () => {
  const id = await save();
  await save({ action: 'ARCHIVE', current: { id, version: 0 } });
  expect(await list()).toHaveLength(0);
  expect(
    await db.storeBanner.findFirst({
      where: { tenantId, storeId, id },
      select: { isActive: true, archivedAt: true },
    }),
  ).toMatchObject({ isActive: false, archivedAt: expect.any(Date) });
  await expect(save({ ...notice, current: { id, version: 1 } })).rejects.toThrow();
});
it('publica em lote apenas cupons autorizados e retira por revogação, vencimento e esgotamento', async () => {
  vi.stubEnv('MENU_BANNERS_PREVIEW', 'true');
  const { menuBatch } = await import('@/server/queries/public-banners');
  const input = {
    tenantStatus: 'ACTIVE' as const,
    storeStatus: 'OPEN' as const,
    isActive: true,
    isReady: true,
    timeZone: 'America/Sao_Paulo',
    scheduleExceptions: [],
    openingHours: 'SUNDAY MONDAY TUESDAY WEDNESDAY THURSDAY FRIDAY SATURDAY'
      .split(' ')
      .map((dayOfWeek) => ({ dayOfWeek, openTime: '00:00', closeTime: '00:00' })),
  };
  async function read(table = false) {
    return (await menuBatch({ id: storeId, tenantId }, [], [], table, input))?.cards;
  }
  async function add(code: string) {
    const id = randomUUID();
    await memory.query(
      'INSERT INTO coupons (id,"tenantId","storeId","isActive","isPublic","maxUsages","usageCount","minOrderValue",code) VALUES ($1,$2,$3,true,true,1,0,3000,$4)',
      [id, tenantId, storeId, code],
    );
    await save({ ...notice, target: { kind: 'COUPON', couponId: id } });
  }
  const { getPublicStoreCoupons } = await import('@/server/queries/public-coupons');
  const shop = () =>
    getPublicStoreCoupons({
      tenantId,
      id: storeId,
      timeZone: input.timeZone,
      schedule: input,
      banners: [{ href: '/loja?coupon=ANTIGO' }],
    });
  expect(await shop()).toEqual([]);
  await add('PUBLICO');
  expect(await shop()).toMatchObject([{ code: 'PUBLICO' }]);
  queries = 0;
  expect(await read()).toMatchObject([{ kind: 'COUPON', code: 'PUBLICO', minimum: 3000 }]);
  const one = queries;
  await add('SEGUNDO');
  await add('TERCEIRO');
  queries = 0;
  expect(await read(true)).toHaveLength(3);
  expect(queries).toBe(one);
  console.info('Consultas adicionais para 1 e 3 cupons', one, queries);
  await memory.exec(
    `UPDATE coupons SET "isPublic"=false WHERE code='PUBLICO'; UPDATE coupons SET "expiresAt"=now() WHERE code='SEGUNDO'; UPDATE coupons SET "usageCount"=1 WHERE code='TERCEIRO'`,
  );
  expect(await read()).toEqual([]);
  expect(await shop()).toEqual([]);
  vi.stubEnv('MENU_BANNERS_PREVIEW', undefined);
});
