// @vitest-environment node
import { randomUUID } from 'node:crypto';

import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { resolveTestDatabaseUrl } from '../support/local-database';

// Regras do convite e do PIN contra um Postgres de verdade, incluindo as que
// dependem de concorrência. Só roda com TEAM_TEST_DATABASE_URL apontando para
// um banco local descartável; qualquer outro endereço é recusado.
const databaseUrl = resolveTestDatabaseUrl(process.env.TEAM_TEST_DATABASE_URL);

const jar = vi.hoisted(() => ({ cookies: new Map<string, string>(), authUserId: '' }));
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => {
      const value = jar.cookies.get(name);
      return value === undefined ? undefined : { name, value };
    },
    set: (name: string, value: string, options: { maxAge?: number }) => {
      if (options.maxAge === 0) jar.cookies.delete(name);
      else jar.cookies.set(name, value);
    },
  }),
}));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: {
      getClaims: async () => ({ data: { claims: { sub: jar.authUserId } }, error: null }),
      signOut: async () => {
        jar.authUserId = '';
        return { error: null };
      },
    },
  }),
}));

// Fora de uma requisição, o cliente real abriria uma conexão por consulta.
vi.mock('@/server/database/client', async () => {
  const { PrismaPg } = await import('@prisma/adapter-pg');
  const { PrismaClient } = await import('@prisma/client');
  let client: InstanceType<typeof PrismaClient> | undefined;
  return {
    getDb: () =>
      (client ??= new PrismaClient({
        adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL, max: 5 }),
      })),
  };
});

describe.skipIf(!databaseUrl)('convite e PIN no banco', { timeout: 15_000 }, async () => {
  vi.stubEnv('DATABASE_URL', databaseUrl ?? '');
  vi.stubEnv('DIRECT_URL', databaseUrl ?? '');
  vi.stubEnv('APP_URL', 'https://painel.exemplo.com');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://exemplo.supabase.co');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_teste');
  vi.stubEnv('TEAM_PIN_SECRET', 'segredo-de-teste-com-mais-de-32-caracteres');
  if (!databaseUrl) return;

  const { getDb } = await import('@/server/database/client');
  const invites = await import('@/server/services/team-invite.service');
  const pins = await import('@/server/services/team-pin.service');
  const team = await import('@/server/services/team.service');
  const { validateCurrentSession, logout } = await import('@/server/services/auth.service');
  const db = getDb();

  let tenantId = '';
  let owner = { id: '', authUserId: '' };

  async function createStore(name: string) {
    const suffix = randomUUID();
    const authUserId = randomUUID();
    const tenant = await db.tenant.create({
      data: {
        name,
        status: 'ACTIVE',
        stores: { create: { name, slug: `s-${suffix}` } },
        members: {
          create: {
            role: 'OWNER',
            user: { create: { name: 'Dono', email: `${suffix}@exemplo.com`, authUserId } },
          },
        },
      },
      include: { members: true },
    });
    return { tenantId: tenant.id, owner: { id: tenant.members[0]!.userId, authUserId } };
  }

  const asOwner = (who = owner) => {
    jar.cookies.clear();
    jar.authUserId = who.authUserId;
  };
  const asNobody = () => {
    jar.cookies.clear();
    jar.authUserId = '';
  };
  const tokenOf = (link: { url: string }) => link.url.split('#')[1]!;
  const invite = (name = 'Lucas Rocha', phone = '(79) 99999-0000') =>
    invites.createTeamInvite(tenantId, { name, phone, role: 'ATTENDANT' });
  async function joined(pin = '4821') {
    const link = await invite();
    asNobody();
    await invites.acceptTeamInvite({ token: tokenOf(link), pin });
    const member = await db.tenantMember.findFirstOrThrow({
      where: { tenantId, role: 'ATTENDANT' },
    });
    return { link, member, device: new Map(jar.cookies) };
  }

  beforeAll(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  beforeEach(async () => {
    ({ tenantId, owner } = await createStore('Burger do Zé'));
    asOwner();
  });

  it('convida, cria o PIN e entra com o acesso de atendente', async () => {
    const link = await invite();
    expect(link.url).toMatch(/^https:\/\/painel\.exemplo\.com\/convite#[\w-]{43}$/);
    asNobody();
    await expect(invites.previewTeamInvite({ token: tokenOf(link) })).resolves.toEqual({
      name: 'Lucas Rocha',
      role: 'ATTENDANT',
      teamName: 'Burger do Zé',
      isNewPin: false,
      userId: null,
    });
    await invites.acceptTeamInvite({ token: tokenOf(link), pin: '4821' });

    const session = await validateCurrentSession();
    expect(session).toMatchObject({
      name: 'Lucas Rocha',
      platformRole: 'USER',
      tenantRole: 'ATTENDANT',
      permissionOverrides: {},
      tenantId,
      authUserId: null,
    });
    // Quem entra com PIN não gerencia a equipe.
    await expect(team.listTeam(tenantId)).rejects.toMatchObject({ statusCode: 403 });

    asOwner();
    const { members, invites: pending } = await team.listTeam(tenantId);
    expect(pending).toEqual([]);
    expect(members[1]).toMatchObject({
      name: 'Lucas Rocha',
      email: null,
      phone: '5579999990000',
      pin: 'ACTIVE',
      status: 'ACTIVE',
    });
  });

  it('não guarda link, PIN nem segredos em lugar nenhum', async () => {
    const { link, device } = await joined();
    const stored = JSON.stringify([
      await db.teamInvite.findMany({ where: { tenantId } }),
      await db.teamPinDevice.findMany({ where: { member: { tenantId } } }),
      await db.auditLog.findMany({ where: { tenantId } }),
    ]);
    expect(stored).not.toContain(tokenOf(link));
    expect(stored).not.toContain('4821');
    for (const secret of device.values()) expect(stored).not.toContain(secret);
  });

  it('usa o convite uma vez só, mesmo com dois acessos ao mesmo tempo', async () => {
    const token = tokenOf(await invite());
    asNobody();
    const results = await Promise.allSettled([
      invites.acceptTeamInvite({ token, pin: '4821' }),
      invites.acceptTeamInvite({ token, pin: '7359' }),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    await expect(invites.acceptTeamInvite({ token, pin: '4821' })).rejects.toThrow('já foi usado');
    expect(await db.tenantMember.count({ where: { tenantId, role: 'ATTENDANT' } })).toBe(1);
  });

  it('recusa convite vencido, cancelado, reenviado e inventado', async () => {
    const expired = tokenOf(await invite());
    await db.teamInvite.updateMany({
      where: { tenantId },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    await expect(invites.acceptTeamInvite({ token: expired, pin: '4821' })).rejects.toThrow(
      'venceu',
    );

    const [pending] = (await team.listTeam(tenantId)).invites;
    const renewed = tokenOf(await invites.resendTeamInvite(tenantId, pending!.id));
    await expect(invites.previewTeamInvite({ token: expired })).rejects.toThrow('cancelado');

    const [current] = (await team.listTeam(tenantId)).invites;
    await invites.cancelTeamInvite(tenantId, current!.id);
    await expect(invites.acceptTeamInvite({ token: renewed, pin: '4821' })).rejects.toThrow(
      'cancelado',
    );
    await expect(
      invites.acceptTeamInvite({ token: pins.newSecret(), pin: '4821' }),
    ).rejects.toThrow('não é válido');
    expect(await db.tenantMember.count({ where: { tenantId } })).toBe(1);
  });

  it('bloqueia o PIN depois de cinco erros, mesmo acertando depois', async () => {
    await joined();
    await logout();
    expect(await validateCurrentSession()).toBeNull();
    for (const remaining of ['Restam 4', 'Restam 3', 'Restam 2', 'Resta 1', 'bloqueado']) {
      await expect(pins.signInWithPin({ pin: '1111' })).rejects.toThrow(remaining);
    }
    await expect(pins.signInWithPin({ pin: '4821' })).rejects.toThrow('bloqueado');
    asOwner();
    expect((await team.listTeam(tenantId)).members[1]!.pin).toBe('LOCKED');
  });

  it('não deixa passar do limite tentando várias vezes ao mesmo tempo', async () => {
    const { member } = await joined();
    await logout();
    await Promise.allSettled(Array.from({ length: 12 }, () => pins.signInWithPin({ pin: '1111' })));
    const failures = await db.auditLog.count({
      where: { userId: member.userId, action: 'LOGIN_FAILED' },
    });
    expect(failures).toBe(5);
  });

  it('volta com o PIN certo e zera os erros', async () => {
    const { member } = await joined();
    await logout();
    await expect(pins.signInWithPin({ pin: '1111' })).rejects.toThrow('Restam 4');
    await pins.signInWithPin({ pin: '4821' });
    expect((await validateCurrentSession())?.userId).toBe(member.userId);
    const device = await db.teamPinDevice.findUniqueOrThrow({ where: { memberId: member.id } });
    expect(device.failedAttempts).toBe(0);
  });

  it('recusa o PIN certo em outro aparelho', async () => {
    await joined();
    asNobody();
    await expect(pins.signInWithPin({ pin: '4821' })).rejects.toThrow('não está liberado');
  });

  it('pede o PIN de novo depois de 12 horas', async () => {
    const { member } = await joined();
    const { sessionExpiresAt } = await db.teamPinDevice.findUniqueOrThrow({
      where: { memberId: member.id },
    });
    const hours = (sessionExpiresAt!.getTime() - Date.now()) / 3_600_000;
    expect(hours).toBeGreaterThan(11.9);
    expect(hours).toBeLessThanOrEqual(12);
    await db.teamPinDevice.update({
      where: { memberId: member.id },
      data: { sessionExpiresAt: new Date(Date.now() - 1000) },
    });
    expect(await validateCurrentSession()).toBeNull();
  });

  it('um link novo desliga o PIN e o aparelho antigos só quando é usado', async () => {
    const { member, device } = await joined();
    asOwner();
    const link = await invites.createMemberPinLink(tenantId, member.id);
    const useOldDevice = () => {
      jar.authUserId = '';
      jar.cookies = new Map(device);
    };
    useOldDevice();
    expect((await validateCurrentSession())?.userId).toBe(member.userId);

    asNobody();
    await invites.acceptTeamInvite({ token: tokenOf(link), pin: '7359' });
    expect((await validateCurrentSession())?.userId).toBe(member.userId);
    useOldDevice();
    expect(await validateCurrentSession()).toBeNull();
    await expect(pins.signInWithPin({ pin: '4821' })).rejects.toThrow('não está liberado');
    expect(await db.tenantMember.count({ where: { tenantId } })).toBe(2);
  });

  it('ao trocar de aparelho, o antigo deixa de receber avisos de pedidos', async () => {
    const { member } = await joined();
    const store = await db.store.findFirstOrThrow({ where: { tenantId } });
    const subscription = await db.webPushSubscription.create({
      data: {
        endpoint: `https://push.exemplo.com/${randomUUID()}`,
        endpointHash: randomUUID().replaceAll('-', '').repeat(2),
        origin: 'https://painel.exemplo.com',
        p256dh: 'chave',
        auth: 'chave',
      },
    });
    await db.storeStaffPushSubscription.create({
      data: {
        tenantId,
        storeId: store.id,
        userId: member.userId,
        webPushSubscriptionId: subscription.id,
      },
    });
    asOwner();
    const link = await invites.createMemberPinLink(tenantId, member.id);
    const active = () =>
      db.storeStaffPushSubscription.count({ where: { userId: member.userId, disabledAt: null } });
    expect(await active()).toBe(1);
    asNobody();
    await invites.acceptTeamInvite({ token: tokenOf(link), pin: '7359' });
    expect(await active()).toBe(0);
  });

  it('corta o acesso na hora ao pausar e ao remover', async () => {
    const { member, device } = await joined();
    const useDevice = () => {
      jar.authUserId = '';
      jar.cookies = new Map(device);
    };
    asOwner();
    await team.updateTeamMember(tenantId, member.id, { isActive: false });
    useDevice();
    expect(await validateCurrentSession()).toBeNull();
    await expect(pins.signInWithPin({ pin: '4821' })).rejects.toThrow('pausado');

    asOwner();
    await team.updateTeamMember(tenantId, member.id, { isActive: true });
    useDevice();
    expect(await validateCurrentSession()).toBeNull();
    await pins.signInWithPin({ pin: '4821' });
    expect(await validateCurrentSession()).not.toBeNull();
    const open = new Map(jar.cookies);

    asOwner();
    await team.removeTeamMember(tenantId, member.id);
    jar.authUserId = '';
    jar.cookies = open;
    expect(await validateCurrentSession()).toBeNull();
    expect(await db.teamPinDevice.count({ where: { memberId: member.id } })).toBe(0);
    // O histórico continua com o nome de quem fez.
    const user = await db.user.findUniqueOrThrow({ where: { id: member.userId } });
    expect(user.name).toBe('Lucas Rocha');
  });

  it('impede o dono de mexer na equipe de outra loja', async () => {
    const { member } = await joined();
    asOwner();
    await invite('Bia Reis', '(79) 98888-0000');
    const [pending] = (await team.listTeam(tenantId)).invites;

    const other = await createStore('Outra loja');
    asOwner(other.owner);
    for (const attempt of [
      () => invite(),
      () => invites.resendTeamInvite(tenantId, pending!.id),
      () => invites.cancelTeamInvite(tenantId, pending!.id),
      () => invites.createMemberPinLink(tenantId, member.id),
    ]) {
      await expect(attempt()).rejects.toMatchObject({ statusCode: 403 });
    }
    // Com o próprio estabelecimento, mas o convite e a pessoa do outro.
    await expect(invites.cancelTeamInvite(other.tenantId, pending!.id)).rejects.toMatchObject({
      statusCode: 404,
    });
    await expect(invites.createMemberPinLink(other.tenantId, member.id)).rejects.toMatchObject({
      statusCode: 404,
    });
  });

  it('nunca dá acesso de dono ou gerente por convite ou PIN', async () => {
    for (const role of ['OWNER', 'MANAGER']) {
      await expect(
        invites.createTeamInvite(tenantId, { name: 'Ana', phone: '79999990000', role }),
      ).rejects.toMatchObject({ statusCode: 400 });
    }
    const { member } = await joined();
    const admin = await db.user.create({
      data: {
        name: 'Suporte',
        email: `${randomUUID()}@exemplo.com`,
        authUserId: randomUUID(),
        platformRole: 'SUPER_ADMIN',
      },
    });
    asOwner({ id: admin.id, authUserId: admin.authUserId! });
    await expect(team.updateTeamMember(tenantId, member.id, { role: 'OWNER' })).rejects.toThrow(
      'entra só com PIN',
    );

    // Mesmo que o papel mude por fora, a sessão de PIN não vale para um dono.
    await db.tenantMember.update({ where: { id: member.id }, data: { role: 'OWNER' } });
    asNobody();
    await expect(pins.signInWithPin({ pin: '4821' })).rejects.toThrow();
  });

  it('registra no histórico o que o Super Admin fez', async () => {
    const admin = await db.user.create({
      data: {
        name: 'Suporte',
        email: `${randomUUID()}@exemplo.com`,
        authUserId: randomUUID(),
        platformRole: 'SUPER_ADMIN',
      },
    });
    asOwner({ id: admin.id, authUserId: admin.authUserId! });
    await invite();
    const log = await db.auditLog.findFirstOrThrow({ where: { tenantId, entity: 'TeamInvite' } });
    expect(log).toMatchObject({ userId: admin.id, metadata: { origin: 'PLATFORM_ADMIN' } });

    asOwner();
    expect((await team.listTeam(tenantId)).invites).toHaveLength(1);
  });

  it('não convida quem já está na equipe e substitui o convite repetido', async () => {
    const first = tokenOf(await invite());
    await invite('Lucas R.');
    expect((await team.listTeam(tenantId)).invites).toHaveLength(1);
    await expect(invites.previewTeamInvite({ token: first })).rejects.toThrow('cancelado');

    asOwner();
    await joined();
    asOwner();
    await expect(invite()).rejects.toThrow('já é de Lucas Rocha');
  });

  async function superAdmin() {
    const admin = await db.user.create({
      data: {
        name: 'Suporte',
        email: `${randomUUID()}@exemplo.com`,
        authUserId: randomUUID(),
        platformRole: 'SUPER_ADMIN',
      },
    });
    return { id: admin.id, authUserId: admin.authUserId! };
  }

  it('o atendente não abre os relatórios, e a liberação vale na hora', async () => {
    const { requireAdvancedReportsContext } = await import('@/features/reports/access');
    const store = await db.store.findFirstOrThrow({ where: { tenantId } });
    await db.storeEntitlement.upsert({
      where: { storeId: store.id },
      create: { tenantId, storeId: store.id, advancedReportsEnabled: true },
      update: { advancedReportsEnabled: true },
    });
    const { member, device } = await joined();
    const useDevice = () => {
      jar.authUserId = '';
      jar.cookies = new Map(device);
    };
    await expect(requireAdvancedReportsContext()).rejects.toMatchObject({ statusCode: 403 });

    asOwner();
    await expect(requireAdvancedReportsContext()).resolves.toBeDefined();
    await team.updateTeamMember(tenantId, member.id, { permissions: { reports: true } });
    useDevice();
    await expect(requireAdvancedReportsContext()).resolves.toBeDefined();

    asOwner();
    await team.updateTeamMember(tenantId, member.id, { permissions: { reports: false } });
    useDevice();
    await expect(requireAdvancedReportsContext()).rejects.toMatchObject({ statusCode: 403 });
  });

  it('nem o Super Admin deixa a loja sem dono ativo', async () => {
    asOwner(await superAdmin());
    const [boss] = (await team.listTeam(tenantId)).members;
    for (const attempt of [
      () => team.updateTeamMember(tenantId, boss!.id, { isActive: false }),
      () => team.updateTeamMember(tenantId, boss!.id, { role: 'MANAGER' }),
      () => team.removeTeamMember(tenantId, boss!.id),
    ]) {
      await expect(attempt()).rejects.toMatchObject({ statusCode: 422 });
    }
    expect(
      await db.tenantMember.count({ where: { tenantId, role: 'OWNER', isActive: true } }),
    ).toBe(1);
  });

  it('o que muda no Super Admin aparece na Equipe, e o contrário', async () => {
    const { member } = await joined();
    const admin = await superAdmin();
    const find = async () =>
      (await team.listTeam(tenantId)).members.find((person) => person.id === member.id);

    asOwner(admin);
    await team.updateTeamMember(tenantId, member.id, { permissions: { cancelOrders: true } });
    asOwner();
    expect((await find())?.permissions.cancelOrders).toBe(true);

    await team.updateTeamMember(tenantId, member.id, { role: 'KITCHEN' });
    asOwner(admin);
    expect(await find()).toMatchObject({ role: 'KITCHEN', permissions: { cancelOrders: false } });
    const logs = await db.auditLog.findMany({
      where: { tenantId, entity: 'TenantMember', entityId: member.id, action: 'UPDATE' },
      orderBy: { createdAt: 'asc' },
    });
    expect(logs.map((log) => [log.userId, (log.metadata as { origin: string }).origin])).toEqual([
      [admin.id, 'PLATFORM_ADMIN'],
      [owner.id, 'STORE_OWNER'],
    ]);
  });

  it('quem já entrava com e-mail continua entrando, com o mesmo acesso', async () => {
    for (const role of ['OWNER', 'MANAGER', 'ATTENDANT'] as const) {
      const authUserId = randomUUID();
      const user = await db.user.create({
        data: {
          name: role,
          email: `${randomUUID()}@exemplo.com`,
          authUserId,
          tenantMembers: { create: { tenantId, role } },
        },
      });
      asOwner({ id: user.id, authUserId });
      expect(await validateCurrentSession()).toMatchObject({
        userId: user.id,
        tenantId,
        tenantRole: role,
        permissionOverrides: {},
      });
    }
  });
});
