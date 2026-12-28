// @vitest-environment node
import { randomUUID } from 'node:crypto';

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { resolveTestDatabaseUrl } from '../support/local-database';

// Só roda com TEAM_TEST_DATABASE_URL em um banco local descartável.
const databaseUrl = resolveTestDatabaseUrl(process.env.TEAM_TEST_DATABASE_URL);

const login = vi.hoisted(() => ({ authUserId: '' }));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined, set: () => undefined }),
}));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: {
      getClaims: async () => ({ data: { claims: { sub: login.authUserId } }, error: null }),
    },
  }),
}));
vi.mock('@/server/database/client', async () => {
  const { PrismaPg } = await import('@prisma/adapter-pg');
  const { PrismaClient } = await import('@prisma/client');
  let client: InstanceType<typeof PrismaClient> | undefined;
  return {
    getDb: () =>
      (client ??= new PrismaClient({
        adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL, max: 1 }),
      })),
  };
});

describe.skipIf(!databaseUrl)('WhatsApp da loja no banco', { timeout: 20_000 }, async () => {
  vi.stubEnv('DATABASE_URL', databaseUrl ?? '');
  vi.stubEnv('DIRECT_URL', databaseUrl ?? '');
  vi.stubEnv('APP_URL', 'https://painel.exemplo.com');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://exemplo.supabase.co');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_teste');
  if (!databaseUrl) return;

  const { getDb } = await import('@/server/database/client');
  const service = await import('@/server/services/store-whatsapp.service');
  const db = getDb();

  async function createTeam(name: string) {
    const tenant = await db.tenant.create({
      data: {
        name,
        status: 'ACTIVE',
        stores: { create: { name, slug: `s-${randomUUID()}` } },
      },
      include: { stores: true },
    });
    const store = tenant.stores[0]!;
    await db.storeSettings.create({ data: { storeId: store.id } });
    const people = {} as Record<'OWNER' | 'MANAGER' | 'ATTENDANT', { id: string; auth: string }>;
    for (const role of ['OWNER', 'MANAGER', 'ATTENDANT'] as const) {
      const auth = randomUUID();
      const user = await db.user.create({
        data: { name: role, email: `${auth}@exemplo.com`, authUserId: auth },
      });
      await db.tenantMember.create({ data: { tenantId: tenant.id, userId: user.id, role } });
      people[role] = { id: user.id, auth };
    }
    return { tenantId: tenant.id, storeId: store.id, slug: store.slug, people };
  }
  type Team = Awaited<ReturnType<typeof createTeam>>;
  const as = (team: Team, role: keyof Team['people']) => {
    login.authUserId = team.people[role].auth;
  };
  const read = async (team: Team, kind: string) =>
    (await service.getStoreWhatsappSetup(team.storeId)).messages.find((m) => m.kind === kind)!;
  const invited = (team: Team, role: keyof Team['people']) =>
    service.shouldInviteToStoreWhatsapp({ ...team, userId: team.people[role].id });

  let a: Team;
  let b: Team;
  beforeEach(async () => {
    vi.stubEnv('STORE_WHATSAPP_ENABLED', 'true');
    a = await createTeam('Açaí da Praça 🍧');
    b = await createTeam('Burger do Zé');
    as(a, 'OWNER');
  });

  it('edita, restaura, marca, desmarca e avisa quando o nome muda', async () => {
    const { storeId, tenantId } = a;
    const original = await read(a, 'WELCOME');
    expect(original.text).toContain('Açaí da Praça 🍧');

    const edited = await service.saveStoreWhatsappMessage(storeId, {
      kind: 'CLOSED',
      before: 'Fechados 🌙',
      after: '',
    });
    expect(edited.text).toBe(`Fechados 🌙\nhttps://painel.exemplo.com/${a.slug}`);

    const restored = await service.saveStoreWhatsappMessage(storeId, {
      kind: 'CLOSED',
      ...edited.originalParts,
    });
    expect(restored.text).toContain('Agora estamos fechados');
    expect(
      await db.storeWhatsappMessage.findFirst({ where: { storeId, kind: 'CLOSED' } }),
    ).toMatchObject({ customBefore: null, customAfter: null });

    const mark = (text: string) =>
      service.setStoreWhatsappMessageActivated(storeId, { kind: 'WELCOME', activated: true, text });
    expect(await mark(original.text)).toMatchObject({ activated: true, warning: null });

    await db.store.update({ where: { id: storeId }, data: { name: 'Açaí Novo' } });
    const renamed = await read(a, 'WELCOME');
    expect(renamed).toMatchObject({ activated: true, warning: 'COPY_AGAIN' });
    await expect(mark(original.text)).rejects.toThrow('O texto mudou');
    expect(await mark(renamed.text)).toMatchObject({ warning: null });

    await expect(
      service.setStoreWhatsappMessageActivated(storeId, { kind: 'WELCOME', activated: false }),
    ).resolves.toMatchObject({ activated: false, warning: null });
    expect(await db.auditLog.count({ where: { tenantId, entity: 'StoreWhatsappMessage' } })).toBe(
      5,
    );
  });

  it('acompanha a loja que deixa de fazer entrega', async () => {
    await db.storeSettings.update({
      where: { storeId: a.storeId },
      data: { deliveryEnabled: false },
    });
    expect((await read(a, 'SHORTCUT')).text).not.toContain('taxa de entrega');
  });

  it('recusa texto vazio, grande demais ou mensagem que não existe', async () => {
    const save = (input: object) => service.saveStoreWhatsappMessage(a.storeId, input as never);
    await expect(save({ kind: 'CLOSED', before: ' ', after: '' })).rejects.toThrow('Escreva');
    await expect(save({ kind: 'CLOSED', before: 'a'.repeat(499), after: '' })).rejects.toThrow(
      '500 caracteres',
    );
    await expect(save({ kind: 'OUTRA', before: 'a', after: '' })).rejects.toThrow('inválida');
    expect(await db.storeWhatsappMessage.count({ where: { storeId: a.storeId } })).toBe(0);
  });

  it('uma loja não vê nem altera os textos da outra', async () => {
    as(b, 'OWNER');
    await service.saveStoreWhatsappMessage(b.storeId, {
      kind: 'WELCOME',
      before: 'Segredo da B',
      after: '',
    });
    as(a, 'OWNER');
    const input = { kind: 'WELCOME', before: 'Invasão', after: '' } as const;
    await expect(service.getStoreWhatsappSetup(b.storeId)).rejects.toThrow();
    await expect(service.saveStoreWhatsappMessage(b.storeId, input)).rejects.toThrow();
    await expect(
      service.setStoreWhatsappMessageActivated(b.storeId, { kind: 'WELCOME', activated: false }),
    ).rejects.toThrow();
    await expect(service.dismissStoreWhatsappInvite(b.storeId)).rejects.toThrow();
    expect(JSON.stringify(await service.getStoreWhatsappSetup(a.storeId))).not.toContain('Segredo');
    as(b, 'OWNER');
    expect((await read(b, 'WELCOME')).parts.before).toBe('Segredo da B');
  });

  it('gerente edita; atendente não entra', async () => {
    as(a, 'MANAGER');
    await expect(service.getStoreWhatsappSetup(a.storeId)).resolves.toBeTruthy();
    as(a, 'ATTENDANT');
    await expect(service.getStoreWhatsappSetup(a.storeId)).rejects.toThrow();
  });

  it('o convite some para quem dispensou e, para todos, na primeira ativação', async () => {
    expect(await invited(a, 'OWNER')).toBe(true);
    await service.dismissStoreWhatsappInvite(a.storeId);
    await service.dismissStoreWhatsappInvite(a.storeId);
    expect(await invited(a, 'OWNER')).toBe(false);
    expect(await invited(a, 'MANAGER')).toBe(true);

    const { text } = await read(a, 'SHORTCUT');
    const input = { kind: 'SHORTCUT' } as const;
    await service.setStoreWhatsappMessageActivated(a.storeId, { ...input, activated: true, text });
    await service.setStoreWhatsappMessageActivated(a.storeId, { ...input, activated: false });
    expect(await invited(a, 'MANAGER')).toBe(false);
    expect(await invited(b, 'OWNER')).toBe(true);
  });

  it('com a chave desligada, nada responde', async () => {
    vi.stubEnv('STORE_WHATSAPP_ENABLED', 'false');
    await expect(service.getStoreWhatsappSetup(a.storeId)).rejects.toThrow('não encontrada');
    await expect(
      service.saveStoreWhatsappMessage(a.storeId, { kind: 'CLOSED', before: 'a', after: '' }),
    ).rejects.toThrow('não encontrada');
    expect(await invited(a, 'OWNER')).toBe(false);
  });
});
