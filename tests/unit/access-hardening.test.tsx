import { render, screen } from '@testing-library/react';
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthorizationError } from '@/server/errors';
import {
  hasTenantPermission,
  Permission,
  type TenantRole,
  defaultTenantAccess,
} from '@/server/permissions';

const mocks = vi.hoisted(() => ({
  role: 'ATTENDANT' as string,
  login: vi.fn(),
  verifyOtp: vi.fn(),
  exchangeCodeForSession: vi.fn(),
  ownerBilling: vi.fn(),
  planOverview: vi.fn(),
  siteOffer: vi.fn(),
  loyaltyFind: vi.fn(),
  redirect: vi.fn((path: string) => {
    throw new Error(`REDIRECT ${path}`);
  }),
}));

vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({ redirect: mocks.redirect }));
vi.mock('@/server/auth', async () => {
  const { AuthorizationError: Denied } = await import('@/server/errors');
  const permissions = await import('@/server/permissions');
  return {
    requirePermission: async (permission: Permission) => {
      if (
        !permissions.hasTenantPermission(defaultTenantAccess(mocks.role as TenantRole), permission)
      ) {
        throw new Denied();
      }
      return { tenantId: 'tenant-1', tenantRole: mocks.role, permissionOverrides: {} };
    },
  };
});
vi.mock('@/server/services/store-context.service', async () => {
  const { requirePermission } = await import('@/server/auth');
  const getContext = async (permission?: Permission) => {
    if (permission) await requirePermission(permission);
    return {
      session: { tenantId: 'tenant-1', tenantRole: mocks.role, permissionOverrides: {} },
      store: {
        id: 'store-1',
        name: 'Pizzaria',
        entitlement: { loyaltyEnabled: true, consumerIdentityEnabled: true },
      },
    };
  };
  return { getActiveStoreContext: getContext, requireActiveStoreContext: getContext };
});
vi.mock('@/server/services/store-feature-gate', () => ({
  getActiveStorePlanOverview: mocks.planOverview,
  isActiveStoreFeatureIncluded: async () => true,
}));
vi.mock('@/server/services/owner-billing.service', () => ({
  getOwnerBilling: mocks.ownerBilling,
}));
vi.mock('@/server/queries/site-offer', () => ({ getSiteOffer: mocks.siteOffer }));
vi.mock('@/server/database/client', () => ({
  getDb: () => ({ loyaltyProgram: { findFirst: mocks.loyaltyFind } }),
}));
vi.mock('@/server/services/auth.service', () => ({ login: mocks.login }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: {
      verifyOtp: mocks.verifyOtp,
      exchangeCodeForSession: mocks.exchangeCodeForSession,
    },
  }),
}));

import LoyaltyPage from '@/app/(dashboard)/dashboard/loyalty/page';
import StorePlanPage from '@/app/(dashboard)/dashboard/plan/page';
import { POST as loginRoute } from '@/app/api/auth/login/route';
import { GET as authCallback } from '@/app/auth/callback/route';
import { GET as authConfirm } from '@/app/auth/confirm/route';
import { FeatureNotIncluded } from '@/components/dashboard/feature-not-included';
import { safeInternalPath } from '@/lib/safe-internal-path';
import { getLoyaltyDashboard } from '@/server/services/loyalty.service';

beforeEach(() => {
  vi.clearAllMocks();
  mocks.role = 'ATTENDANT';
  mocks.verifyOtp.mockResolvedValue({ error: null });
  mocks.exchangeCodeForSession.mockResolvedValue({ error: null });
  mocks.siteOffer.mockResolvedValue({
    trialDays: 30,
    prices: { ESSENTIAL: 3300, PROFESSIONAL: 4400, COMPLETE: 5500 },
  });
  mocks.login.mockResolvedValue({ user: { id: 'user-1' }, destination: '/dashboard' });
});

describe('Fidelidade e Plano pelo endereço', () => {
  it.each([
    [LoyaltyPage, 'Fidelidade'],
    [StorePlanPage, 'Plano'],
  ])('tira o atendente da página sem carregar dados (%#)', async (page) => {
    await expect(page()).rejects.toThrow('REDIRECT /dashboard/stores?access=denied');
    expect(mocks.planOverview).not.toHaveBeenCalled();
    expect(mocks.ownerBilling).not.toHaveBeenCalled();
    expect(mocks.loyaltyFind).not.toHaveBeenCalled();
  });

  it('o gerente vê os recursos, sem cobrança nem valores', async () => {
    mocks.role = 'MANAGER';
    mocks.planOverview.mockResolvedValue({
      storeId: 'store-1',
      storeName: 'Pizzaria',
      canChangePlan: false,
      planLabel: 'Essencial',
      planKey: 'ESSENTIAL',
      limits: null,
      alwaysIncluded: [],
      branding: [],
      features: [{ key: 'kds', label: 'Cozinha', description: 'Tela', included: false }],
    });
    const { container } = render(await StorePlanPage());
    expect(screen.getByRole('heading', { name: 'Plano e recursos' })).toBeInTheDocument();
    expect(container.textContent).toContain('Cozinha');
    expect(container.textContent).not.toMatch(/R\$|fatura/i);
    expect(mocks.ownerBilling).not.toHaveBeenCalled();
  });

  it('nega os dados da Fidelidade também no serviço', async () => {
    await expect(getLoyaltyDashboard()).rejects.toBeInstanceOf(AuthorizationError);
    expect(mocks.loyaltyFind).not.toHaveBeenCalled();
  });

  it('mantém o acesso de proprietário e gerente', () => {
    for (const permission of [Permission.VIEW_LOYALTY, Permission.VIEW_STORE_PLAN]) {
      expect(hasTenantPermission(defaultTenantAccess('OWNER'), permission)).toBe(true);
      expect(hasTenantPermission(defaultTenantAccess('MANAGER'), permission)).toBe(true);
      expect(hasTenantPermission(defaultTenantAccess('ATTENDANT'), permission)).toBe(false);
    }
  });
});

describe('plano nos avisos do painel', () => {
  it.each([true, false])('recurso fora do plano com canViewPlan=%s', async (canViewPlan) => {
    mocks.planOverview.mockResolvedValue({
      canViewPlan,
      canChangePlan: false,
      planKey: null,
      storeName: 'Pizzaria',
    });
    const { container } = render(await FeatureNotIncluded({ feature: 'kds' }));
    expect(Boolean(screen.queryByRole('link', { name: 'Comparar planos' }))).toBe(canViewPlan);
    // O valor é o salvo no Super Admin, não um preço fixo no código.
    expect(/R\$\s44\/mês/.test(container.textContent ?? '')).toBe(canViewPlan);
    expect(/R\$/.test(container.textContent ?? '')).toBe(canViewPlan);
  });

  it('sem conseguir ler os preços, ainda explica o recurso e não mostra valor', async () => {
    mocks.siteOffer.mockRejectedValue(new Error('banco fora do ar'));
    mocks.planOverview.mockResolvedValue({
      canViewPlan: true,
      canChangePlan: false,
      planKey: null,
      storeName: 'Pizzaria',
    });
    const { container } = render(await FeatureNotIncluded({ feature: 'kds' }));
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('não está no plano');
    expect(container.textContent).not.toContain('R$');
  });
});

describe('endereço usado no limite de tentativas de login', () => {
  it('usa o IP da Cloudflare, e não o que o visitante informou', async () => {
    const response = await loginRoute(
      new NextRequest('https://app.test/api/auth/login', {
        method: 'POST',
        headers: { 'cf-connecting-ip': '203.0.113.7', 'x-forwarded-for': '1.1.1.1, 203.0.113.7' },
        body: JSON.stringify({ email: 'ana@exemplo.com', password: 'Senha-de-teste-1' }),
      }),
    );
    expect(response.status).toBe(200);
    expect(mocks.login).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ ipAddress: '203.0.113.7' }),
    );
  });
});

describe('retorno do login para dentro do site', () => {
  const hostile = [
    '//evil.example',
    '/\\evil.example',
    '/\\/evil.example',
    '/.//evil.example',
    '/x/..//evil.example',
    '/\t/evil.example',
    'https://evil.example',
  ];

  it.each(hostile)('recusa %j', async (next) => {
    expect(safeInternalPath(next)).toBeNull();
    const query = `next=${encodeURIComponent(next)}`;
    const callback = await authCallback(
      new NextRequest(`https://app.test/auth/callback?code=c&${query}`),
    );
    const confirm = await authConfirm(
      new NextRequest(`https://app.test/auth/confirm?token_hash=t&type=signup&${query}`),
    );
    expect(callback.headers.get('location')).toBe('https://app.test/dashboard');
    expect(confirm.headers.get('location')).toBe('https://app.test/dashboard');
  });

  it.each(['/reset-password', '/auth/concluir-cadastro', '/dashboard/orders?order=1#topo'])(
    'mantém %s',
    async (next) => {
      const response = await authCallback(
        new NextRequest(`https://app.test/auth/callback?code=c&next=${encodeURIComponent(next)}`),
      );
      expect(response.headers.get('location')).toBe(`https://app.test${next}`);
    },
  );
});
