import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  AuthenticationError,
  AuthorizationError,
  BusinessRuleError,
  NotFoundError,
  TenantAccessError,
} from '@/server/errors';
import { touchLastAccess } from '@/server/repositories/tenant-member.repository';
import {
  getStoreTeam,
  getTeamMemberActivity,
  listTeam,
  removeTeamMember,
  updateTeamMember,
} from '@/server/services/team.service';

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  findFirst: vi.fn(),
  findMany: vi.fn(),
  count: vi.fn(),
  update: vi.fn(),
  queryRaw: vi.fn(),
  auditCreate: vi.fn(),
  auditFindMany: vi.fn(),
  orderFindMany: vi.fn(),
  updateMany: vi.fn(),
  findStore: vi.fn(),
  notify: vi.fn(),
  disablePush: vi.fn(),
}));

// A autorização verdadeira roda aqui; só a leitura da sessão é simulada.
vi.mock('@/server/services/auth.service', () => ({ validateCurrentSession: mocks.session }));
vi.mock('@/lib/pusher/server', () => ({ notifyTeamAccessChanged: mocks.notify }));
vi.mock('@/server/repositories/store.repository', () => ({ findStoreScopeById: mocks.findStore }));
vi.mock('@/server/database/client', () => {
  const client = {
    tenantMember: {
      findFirst: mocks.findFirst,
      findMany: mocks.findMany,
      count: mocks.count,
      update: mocks.update,
      updateMany: mocks.updateMany,
    },
    auditLog: { create: mocks.auditCreate, findMany: mocks.auditFindMany },
    order: { findMany: mocks.orderFindMany },
    store: { count: async () => 1 },
    storeEntitlement: { count: async () => 1 },
    tenant: { findUnique: async () => null },
    teamInvite: { findMany: async () => [], updateMany: vi.fn() },
    storeStaffPushSubscription: { updateMany: mocks.disablePush },
    teamPinDevice: { updateMany: vi.fn(), deleteMany: vi.fn() },
    $queryRaw: mocks.queryRaw,
  };
  return {
    getDb: () => ({
      ...client,
      $transaction: (callback: (tx: typeof client) => unknown) => callback(client),
    }),
  };
});

function session(tenantRole: string | null, overrides: Record<string, unknown> = {}) {
  return {
    userId: 'owner-user',
    platformRole: 'USER',
    tenantRole,
    permissionOverrides: {},
    tenantId: 'tenant-1',
    ...overrides,
  };
}
const superAdmin = session(null, {
  userId: 'admin-user',
  platformRole: 'SUPER_ADMIN',
  tenantId: null,
});

function member(overrides: Record<string, unknown> = {}) {
  return {
    id: 'member-1',
    userId: 'user-1',
    role: 'ATTENDANT',
    isActive: true,
    user: { name: 'Ana', email: 'ana@exemplo.com', isActive: true },
    canManageOrders: null,
    canUsePos: null,
    canCancelOrders: null,
    canManageCatalog: null,
    canViewReports: null,
    ...overrides,
  };
}

const NO_OVERRIDES = {
  canManageOrders: null,
  canUsePos: null,
  canCancelOrders: null,
  canManageCatalog: null,
  canViewReports: null,
};

const savedData = () => mocks.update.mock.calls[0]![0].data;
const audit = () => mocks.auditCreate.mock.calls[0]![0].data;

describe('equipe do estabelecimento', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.session.mockResolvedValue(session('OWNER'));
    mocks.findFirst.mockResolvedValue(member());
    mocks.count.mockResolvedValue(1);
    mocks.update.mockImplementation(({ data }) => Promise.resolve({ id: 'member-1', ...data }));
  });

  it('avisa o painel da pessoa só quando algo mudou de verdade', async () => {
    await updateTeamMember('tenant-1', 'member-1', { isActive: true });
    expect(mocks.notify).not.toHaveBeenCalled();

    await updateTeamMember('tenant-1', 'member-1', { isActive: false });
    await updateTeamMember('tenant-1', 'member-1', { permissions: { orders: false } });
    await removeTeamMember('tenant-1', 'member-1');
    expect(mocks.notify.mock.calls).toEqual(Array(3).fill(['tenant-1', 'user-1']));
  });

  describe('quem pode gerenciar', () => {
    it.each(['MANAGER', 'ATTENDANT', 'WAITER', 'KITCHEN', 'COURIER'])(
      'bloqueia %s',
      async (role) => {
        const everything = {
          orders: true,
          pos: true,
          cancelOrders: true,
          catalog: true,
          reports: true,
        };
        mocks.session.mockResolvedValue(session(role, { permissionOverrides: everything }));

        await expect(listTeam('tenant-1')).rejects.toBeInstanceOf(AuthorizationError);
        await expect(
          updateTeamMember('tenant-1', 'member-1', { isActive: false }),
        ).rejects.toBeInstanceOf(AuthorizationError);
        await expect(removeTeamMember('tenant-1', 'member-1')).rejects.toBeInstanceOf(
          AuthorizationError,
        );
        expect(mocks.findMany).not.toHaveBeenCalled();
        expect(mocks.update).not.toHaveBeenCalled();
      },
    );

    it('bloqueia o dono de outro estabelecimento e quem não entrou', async () => {
      await expect(listTeam('tenant-2')).rejects.toBeInstanceOf(TenantAccessError);
      await expect(
        updateTeamMember('tenant-2', 'member-1', { isActive: false }),
      ).rejects.toBeInstanceOf(TenantAccessError);
      await expect(removeTeamMember('tenant-2', 'member-1')).rejects.toBeInstanceOf(
        TenantAccessError,
      );

      mocks.session.mockResolvedValue(null);
      await expect(removeTeamMember('tenant-1', 'member-1')).rejects.toBeInstanceOf(
        AuthenticationError,
      );
      expect(mocks.update).not.toHaveBeenCalled();
    });

    it('procura a pessoa só dentro do estabelecimento e ignora removidos', async () => {
      mocks.findFirst.mockResolvedValue(null);
      await expect(
        updateTeamMember('tenant-1', 'member-x', { isActive: false }),
      ).rejects.toBeInstanceOf(NotFoundError);
      expect(mocks.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'member-x', tenantId: 'tenant-1', removedAt: null },
        }),
      );
    });

    it('para se o dono perdeu o acesso enquanto esperava a trava', async () => {
      mocks.count.mockResolvedValue(0);
      await expect(removeTeamMember('tenant-1', 'member-1')).rejects.toBeInstanceOf(
        AuthorizationError,
      );
      expect(mocks.update).not.toHaveBeenCalled();
    });
  });

  describe('limites do dono', () => {
    it('não muda o próprio acesso nem o de outro proprietário', async () => {
      for (const target of [
        member({ userId: 'owner-user', role: 'OWNER' }),
        member({ role: 'OWNER' }),
      ]) {
        mocks.findFirst.mockResolvedValue(target);
        await expect(
          updateTeamMember('tenant-1', 'member-1', { isActive: false }),
        ).rejects.toBeInstanceOf(AuthorizationError);
        await expect(removeTeamMember('tenant-1', 'member-1')).rejects.toBeInstanceOf(
          AuthorizationError,
        );
      }
      expect(mocks.update).not.toHaveBeenCalled();
    });

    it.each(['OWNER', 'MANAGER'])('não dá o papel %s', async (role) => {
      await expect(updateTeamMember('tenant-1', 'member-1', { role })).rejects.toBeInstanceOf(
        AuthorizationError,
      );
      expect(mocks.update).not.toHaveBeenCalled();
    });

    it.each(['KITCHEN', 'COURIER'])('dá o papel %s sem ajustes', async (role) => {
      mocks.findFirst.mockResolvedValue(member({ canViewReports: true }));
      await updateTeamMember('tenant-1', 'member-1', { role });
      expect(savedData()).toEqual({ role, isActive: true, ...NO_OVERRIDES });

      await expect(
        updateTeamMember('tenant-1', 'member-1', { role, permissions: { reports: true } }),
      ).rejects.toThrow('acesso fixo');
    });

    it('recusa o papel de Super Admin', async () => {
      const role = 'SUPER_ADMIN';
      await expect(updateTeamMember('tenant-1', 'member-1', { role })).rejects.toThrow(
        'Revise os campos destacados.',
      );
    });

    it('recusa campos e permissões desconhecidos', async () => {
      for (const input of [
        { platformRole: 'SUPER_ADMIN' },
        { isActive: true, tenantId: 'tenant-2' },
        { permissions: { team: true } },
        { permissions: {} },
        {},
      ]) {
        await expect(updateTeamMember('tenant-1', 'member-1', input)).rejects.toThrow(
          'Revise os campos destacados.',
        );
      }
      expect(mocks.queryRaw).not.toHaveBeenCalled();
    });

    it('pode ajustar, pausar e rebaixar um gerente', async () => {
      mocks.findFirst.mockResolvedValue(member({ role: 'MANAGER', canViewReports: false }));
      await updateTeamMember('tenant-1', 'member-1', { role: 'ATTENDANT' });
      // Os ajustes valiam para o papel antigo.
      expect(savedData()).toEqual({ role: 'ATTENDANT', isActive: true, ...NO_OVERRIDES });
      expect(audit().metadata.summary).toBe('Papel alterado para atendente');
    });
  });

  describe('permissões por pessoa', () => {
    it('libera uma área e registra quem mudou o quê', async () => {
      await updateTeamMember('tenant-1', 'member-1', { permissions: { cancelOrders: true } });

      expect(savedData()).toEqual({
        role: 'ATTENDANT',
        isActive: true,
        ...NO_OVERRIDES,
        canCancelOrders: true,
      });
      expect(audit()).toMatchObject({
        tenantId: 'tenant-1',
        userId: 'owner-user',
        action: 'UPDATE',
        entity: 'TenantMember',
        entityId: 'member-1',
        metadata: {
          memberUserId: 'user-1',
          origin: 'STORE_OWNER',
          summary: 'Liberou: cancelar pedidos',
          previous: { permissions: { cancelOrders: false } },
          next: { permissions: { cancelOrders: true } },
        },
      });
    });

    it('mantém os outros ajustes e volta ao padrão exato do papel', async () => {
      mocks.findFirst.mockResolvedValue(
        member({ role: 'MANAGER', canViewReports: false, canUsePos: false }),
      );
      await updateTeamMember('tenant-1', 'member-1', { permissions: { reports: true } });
      // Nulo, e não `true`: o gerente não ganha o relatório completo do dono.
      expect(savedData()).toMatchObject({ canViewReports: null, canUsePos: false });
    });

    it('não grava nem registra quando nada muda', async () => {
      await updateTeamMember('tenant-1', 'member-1', {
        role: 'ATTENDANT',
        isActive: true,
        permissions: { orders: true },
      });
      expect(mocks.update).not.toHaveBeenCalled();
      expect(mocks.auditCreate).not.toHaveBeenCalled();
    });

    it('não aceita ajuste para proprietário', async () => {
      mocks.session.mockResolvedValue(superAdmin);
      mocks.findFirst.mockResolvedValue(member({ role: 'OWNER' }));
      await expect(
        updateTeamMember('tenant-1', 'member-1', { permissions: { orders: false } }),
      ).rejects.toBeInstanceOf(BusinessRuleError);
    });
  });

  describe('pausar e remover', () => {
    it('pausa e reativa sem perder os ajustes', async () => {
      mocks.findFirst.mockResolvedValue(member({ canCancelOrders: true }));
      await updateTeamMember('tenant-1', 'member-1', { isActive: false });
      expect(savedData()).toMatchObject({ isActive: false, canCancelOrders: true });
      expect(audit()).toMatchObject({
        action: 'STATUS_CHANGE',
        metadata: { summary: 'Acesso desativado' },
      });
    });

    it('remove sem apagar o vínculo', async () => {
      await removeTeamMember('tenant-1', 'member-1');
      expect(savedData()).toEqual({ isActive: false, removedAt: expect.any(Date) });
      expect(mocks.disablePush).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ disabledReason: 'member_inactive' }),
        }),
      );
      expect(audit()).toMatchObject({
        action: 'DELETE',
        userId: 'owner-user',
        metadata: { origin: 'STORE_OWNER', summary: 'Pessoa removida da equipe' },
      });
    });
  });

  describe('super admin', () => {
    beforeEach(() => mocks.session.mockResolvedValue(superAdmin));

    it('usa as mesmas regras em qualquer loja e fica registrado como suporte', async () => {
      await updateTeamMember('tenant-9', 'member-1', { role: 'MANAGER' });
      expect(savedData()).toMatchObject({ role: 'MANAGER' });
      expect(audit()).toMatchObject({
        tenantId: 'tenant-9',
        userId: 'admin-user',
        metadata: { origin: 'PLATFORM_ADMIN' },
      });
    });

    it('não deixa a loja sem proprietário ativo', async () => {
      mocks.findFirst.mockResolvedValue(member({ role: 'OWNER' }));
      mocks.count.mockResolvedValue(0);
      await expect(
        updateTeamMember('tenant-1', 'member-1', { isActive: false }),
      ).rejects.toBeInstanceOf(BusinessRuleError);
      await expect(
        updateTeamMember('tenant-1', 'member-1', { role: 'MANAGER' }),
      ).rejects.toBeInstanceOf(BusinessRuleError);
      await expect(removeTeamMember('tenant-1', 'member-1')).rejects.toBeInstanceOf(
        BusinessRuleError,
      );
      expect(mocks.update).not.toHaveBeenCalled();
    });

    it('trava a equipe antes de ler a pessoa e contar proprietários', async () => {
      mocks.findFirst.mockResolvedValue(member({ role: 'OWNER' }));
      await updateTeamMember('tenant-1', 'member-1', { isActive: false });

      const [sql, tenantId] = mocks.queryRaw.mock.calls[0]!;
      expect(sql.join('?')).toContain('FROM "tenants" WHERE "id" = ? FOR NO KEY UPDATE');
      expect(tenantId).toBe('tenant-1');
      const lockOrder = mocks.queryRaw.mock.invocationCallOrder[0]!;
      expect(lockOrder).toBeLessThan(mocks.findFirst.mock.invocationCallOrder[0]!);
      expect(lockOrder).toBeLessThan(mocks.count.mock.invocationCallOrder[0]!);
    });
  });

  it('lista a equipe com o que cada um pode fazer e o que o dono pode mudar', async () => {
    const user = { name: 'Ana', email: 'ana@exemplo.com', isActive: true };
    const extra = { phone: null, lastAccessAt: null, createdAt: new Date(0) };
    mocks.findMany.mockResolvedValue([
      { ...member({ id: 'm-1', userId: 'owner-user', role: 'OWNER' }), ...extra, user },
      { ...member({ id: 'm-2', canUsePos: false }), ...extra, user },
      { ...member({ id: 'm-3', isActive: false }), ...extra, user },
      { ...member({ id: 'm-4' }), ...extra, user: { ...user, isActive: false } },
    ]);

    const team = await listTeam('tenant-1');

    expect(mocks.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { tenantId: 'tenant-1', removedAt: null } }),
    );
    expect(team.assignableRoles).toEqual(['ATTENDANT', 'WAITER', 'KITCHEN', 'COURIER']);
    expect(
      team.members.map(({ status, canManage, isSelf }) => ({ status, canManage, isSelf })),
    ).toEqual([
      { status: 'ACTIVE', canManage: false, isSelf: true },
      { status: 'ACTIVE', canManage: true, isSelf: false },
      { status: 'PAUSED', canManage: true, isSelf: false },
      { status: 'BLOCKED', canManage: true, isSelf: false },
    ]);
    expect(team.members[1]!.permissions).toEqual({
      orders: true,
      pos: false,
      cancelOrders: false,
      catalog: false,
      reports: false,
    });
  });

  it('mostra a atividade só dentro do estabelecimento, com número e valor do pedido', async () => {
    const createdAt = new Date(0);
    mocks.findFirst.mockResolvedValue({ id: 'member-1' });
    mocks.auditFindMany.mockResolvedValue([
      {
        id: '1',
        action: 'ORDER_ACCEPTED',
        entity: 'Order',
        entityId: 'o-1',
        metadata: {},
        createdAt,
      },
      {
        id: '2',
        action: 'ORDER_CREATED',
        entity: 'Order',
        entityId: 'o-2',
        metadata: {},
        createdAt,
      },
      {
        id: '3',
        action: 'PAYMENT_CONFIRMED',
        entity: 'Payment',
        entityId: 'p-1',
        metadata: { orderId: 'o-1' },
        createdAt,
      },
      {
        id: '4',
        action: 'ORDER_READY',
        entity: 'Order',
        entityId: 'sumiu',
        metadata: {},
        createdAt,
      },
      { id: '5', action: 'LOGIN', entity: 'User', entityId: 'user-1', metadata: null, createdAt },
    ]);
    mocks.orderFindMany.mockResolvedValue([
      { id: 'o-1', orderNumber: 104, total: 5000 },
      { id: 'o-2', orderNumber: 105, total: 2800 },
    ]);

    const activity = await getTeamMemberActivity('tenant-1', 'member-1');

    expect(activity.map((item) => item.text.replace(/\s/g, ' '))).toEqual([
      'Aceitou o pedido #104',
      'Vendeu R$ 28,00 no PDV',
      'Confirmou o pagamento do pedido #104',
      'Marcou como pronto o pedido',
      'Entrou no painel',
    ]);
    for (const query of [mocks.auditFindMany, mocks.orderFindMany]) {
      expect(query.mock.calls[0]![0].where.tenantId).toBe('tenant-1');
    }
    await expect(getTeamMemberActivity('tenant-2', 'member-1')).rejects.toBeInstanceOf(
      TenantAccessError,
    );
    mocks.session.mockResolvedValue(session('MANAGER'));
    await expect(getTeamMemberActivity('tenant-1', 'member-1')).rejects.toBeInstanceOf(
      AuthorizationError,
    );
  });

  it('abre a página só para o dono da loja', async () => {
    mocks.findMany.mockResolvedValue([]);
    mocks.findStore.mockResolvedValue({ id: 'store-1', timeZone: 'America/Sao_Paulo' });
    await expect(getStoreTeam('store-1')).resolves.toMatchObject({ tenantId: 'tenant-1' });

    mocks.findStore.mockResolvedValue(null);
    await expect(getStoreTeam('store-de-outro')).rejects.toBeInstanceOf(TenantAccessError);
    mocks.session.mockResolvedValue(session('ATTENDANT'));
    await expect(getStoreTeam('store-1')).rejects.toBeInstanceOf(AuthorizationError);
  });

  it('grava o último acesso no máximo a cada cinco minutos', async () => {
    await touchLastAccess({ id: 'm-1', lastAccessAt: new Date() });
    expect(mocks.updateMany).not.toHaveBeenCalled();
    await touchLastAccess({ id: 'm-1', lastAccessAt: null });
    await touchLastAccess({ id: 'm-1', lastAccessAt: new Date(Date.now() - 6 * 60_000) });
    expect(mocks.updateMany).toHaveBeenCalledTimes(2);
  });
});
