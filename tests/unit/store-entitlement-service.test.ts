import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ValidationError } from '@/server/errors';
import { updateStoreEntitlement } from '@/server/services/store-entitlement.service';
import type { StoreEntitlementInput } from '@/schemas/store-entitlement';

const mocks = vi.hoisted(() => ({
  requireSuperAdminStoreAccess: vi.fn(),
  ensureStoreEntitlement: vi.fn(),
  lockStoreEntitlement: vi.fn(),
  getDb: vi.fn(),
  entitlementFind: vi.fn(),
  entitlementUpdate: vi.fn(),
  assetAggregate: vi.fn(),
  bannerCount: vi.fn(),
  domainCount: vi.fn(),
  customizationFind: vi.fn(),
  auditCreate: vi.fn(),
  slaDeliveryUpdate: vi.fn(),
  slaAlertUpdate: vi.fn(),
  loyaltyProgramCount: vi.fn(),
  returnCampaignCount: vi.fn(),
  availability: vi.fn(),
  isDeployedRuntime: vi.fn(),
}));

vi.mock('@/server/services/entitlement-availability', () => ({
  getEntitlementEnvironmentAvailability: mocks.availability,
}));
vi.mock('@/server/runtime-environment', () => ({ isDeployedRuntime: mocks.isDeployedRuntime }));

vi.mock('@/server/auth', () => ({
  requireSuperAdminStoreAccess: mocks.requireSuperAdminStoreAccess,
}));
vi.mock('@/server/repositories/store-entitlement.repository', () => ({
  entitlementSelect: { id: true },
  ensureStoreEntitlement: mocks.ensureStoreEntitlement,
  lockStoreEntitlement: mocks.lockStoreEntitlement,
}));
vi.mock('@/server/database/client', () => ({ getDb: mocks.getDb }));

const input: StoreEntitlementInput = {
  maxAssetCount: 25,
  maxAssetStorageBytes: 50 * 1024 * 1024,
  maxBanners: 5,
  allowedLayoutTemplates: ['CLASSIC_LIST', 'MODERN_GRID', 'EDITORIAL_HERO'],
  allowedVisualPresets: [
    'CLASSIC',
    'MODERN',
    'MINIMALIST',
    'BURGER',
    'PIZZA',
    'ACAI_DESSERT',
    'EXECUTIVE_RESTAURANT',
    'DARK_PREMIUM',
  ],
  advancedTypographyEnabled: true,
  customDomainEnabled: false,
  platformBrandingRemovalEnabled: false,
  scheduledBannersEnabled: false,
  onlinePaymentsEnabled: false,
  operationalSlaEnabled: false,
  kdsEnabled: false,
  advancedReportsEnabled: false,
  orderPrintingEnabled: false,
  dineInQrEnabled: false,
  combosPromotionsEnabled: false,
  posEnabled: false,
  consumerIdentityEnabled: false,
  consumerConvenienceV2Enabled: false,
  loyaltyEnabled: false,
  loyaltyAdvancedRewardsEnabled: false,
  customerRelationshipEnabled: false,
};

const current = {
  id: 'entitlement-1',
  tenantId: 'tenant-1',
  storeId: 'store-1',
  ...input,
  operationalSlaEnabledAt: null,
  allowedLayoutTemplates: [...input.allowedLayoutTemplates],
  allowedVisualPresets: [...input.allowedVisualPresets],
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe('StoreEntitlementService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireSuperAdminStoreAccess.mockResolvedValue({
      session: { userId: 'admin-1' },
      store: { slug: 'loja-teste' },
    });
    mocks.ensureStoreEntitlement.mockResolvedValue(current);
    mocks.lockStoreEntitlement.mockResolvedValue({ id: current.id });
    mocks.entitlementFind.mockResolvedValue(current);
    mocks.entitlementUpdate.mockResolvedValue(current);
    mocks.assetAggregate.mockResolvedValue({ _count: { id: 0 }, _sum: { sizeBytes: 0 } });
    mocks.bannerCount.mockResolvedValue(0);
    mocks.domainCount.mockResolvedValue(0);
    mocks.customizationFind.mockResolvedValue(null);
    mocks.auditCreate.mockResolvedValue({ id: 'audit-1' });
    mocks.loyaltyProgramCount.mockResolvedValue(0);
    mocks.returnCampaignCount.mockResolvedValue(0);
    mocks.isDeployedRuntime.mockReturnValue(false);
    mocks.availability.mockReturnValue({
      onlinePayments: { available: true, reason: null },
      consumerIdentity: { available: true, reason: null },
    });
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([{ now: new Date('2026-08-17T12:00:00.000Z') }]),
      storeEntitlement: {
        findUniqueOrThrow: mocks.entitlementFind,
        update: mocks.entitlementUpdate,
      },
      storeAsset: { aggregate: mocks.assetAggregate },
      storeBanner: { count: mocks.bannerCount },
      storeDomain: { count: mocks.domainCount },
      storeCustomization: { findUnique: mocks.customizationFind },
      auditLog: { create: mocks.auditCreate },
      orderOperationalSlaDelivery: { updateMany: mocks.slaDeliveryUpdate },
      orderOperationalSlaAlert: { updateMany: mocks.slaAlertUpdate },
      loyaltyProgram: { count: mocks.loyaltyProgramCount },
      customerReturnCampaign: { count: mocks.returnCampaignCount },
    };
    mocks.getDb.mockReturnValue({
      $transaction: (callback: (client: typeof tx) => unknown) => callback(tx),
    });
  });

  it('não inclui banners de Ofertas e arquivados nos limites de Aparência', async () => {
    vi.stubEnv('MENU_BANNERS_SCHEMA_READY', 'true');
    try {
      await updateStoreEntitlement('tenant-1', 'store-1', input);
      expect(mocks.bannerCount).toHaveBeenCalledTimes(2);
      for (const [arg] of mocks.bannerCount.mock.calls)
        expect(arg.where).toMatchObject({ tenantId: 'tenant-1', storeId: 'store-1', kind: null });
      expect(mocks.entitlementUpdate).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllEnvs();
    }
  });
  it('atualiza limites sob lock e gera auditoria com valores seguros', async () => {
    await updateStoreEntitlement('tenant-1', 'store-1', input);

    expect(mocks.lockStoreEntitlement).toHaveBeenCalledWith(
      expect.any(Object),
      'tenant-1',
      'store-1',
    );
    expect(mocks.entitlementUpdate).toHaveBeenCalledWith({
      where: { storeId: 'store-1' },
      data: { ...input, operationalSlaEnabledAt: null },
      select: { id: true },
    });
    expect(mocks.auditCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'ENTITLEMENT_UPDATED',
        tenantId: 'tenant-1',
        storeId: 'store-1',
      }),
    });
  });

  it('grava o relógio do banco somente na primeira ativação', async () => {
    await updateStoreEntitlement('tenant-1', 'store-1', {
      ...input,
      operationalSlaEnabled: true,
    });

    expect(mocks.entitlementUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          operationalSlaEnabled: true,
          operationalSlaEnabledAt: new Date('2026-08-17T12:00:00.000Z'),
        }),
      }),
    );
  });

  it('preserva a ativação existente em true para true', async () => {
    const enabledAt = new Date('2026-08-17T10:00:00.000Z');
    mocks.entitlementFind.mockResolvedValue({
      ...current,
      operationalSlaEnabled: true,
      operationalSlaEnabledAt: enabledAt,
    });

    await updateStoreEntitlement('tenant-1', 'store-1', {
      ...input,
      operationalSlaEnabled: true,
    });

    expect(mocks.entitlementUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ operationalSlaEnabledAt: enabledAt }),
      }),
    );
  });

  it('limpa a ativação e encerra deliveries pendentes ao desabilitar', async () => {
    mocks.entitlementFind.mockResolvedValue({
      ...current,
      operationalSlaEnabled: true,
      operationalSlaEnabledAt: new Date('2026-08-17T10:00:00.000Z'),
    });

    await updateStoreEntitlement('tenant-1', 'store-1', input);

    expect(mocks.entitlementUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ operationalSlaEnabledAt: null }),
      }),
    );
    expect(mocks.slaDeliveryUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'SKIPPED',
          lastError: 'operational_sla_disabled',
        }),
      }),
    );
    expect(mocks.slaAlertUpdate).toHaveBeenCalled();
  });

  it('não reduz o limite abaixo do uso atual', async () => {
    mocks.assetAggregate.mockResolvedValue({ _count: { id: 3 }, _sum: { sizeBytes: 1024 } });

    await expect(
      updateStoreEntitlement('tenant-1', 'store-1', { ...input, maxAssetCount: 2 }),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(mocks.entitlementUpdate).not.toHaveBeenCalled();
    expect(mocks.auditCreate).not.toHaveBeenCalled();
  });

  it('não liga Pix automático novo em ambiente publicado sem a integração pronta', async () => {
    mocks.isDeployedRuntime.mockReturnValue(true);
    mocks.availability.mockReturnValue({
      onlinePayments: { available: false, reason: 'Mercado Pago desligado.' },
      consumerIdentity: { available: true, reason: null },
    });

    await expect(
      updateStoreEntitlement('tenant-1', 'store-1', { ...input, onlinePaymentsEnabled: true }),
    ).rejects.toThrow('Pagamento online indisponível neste ambiente: Mercado Pago desligado.');
    expect(mocks.entitlementUpdate).not.toHaveBeenCalled();
  });

  it('mantém Pix automático de quem já tinha mesmo com a integração desligada', async () => {
    mocks.isDeployedRuntime.mockReturnValue(true);
    mocks.availability.mockReturnValue({
      onlinePayments: { available: false, reason: 'Mercado Pago desligado.' },
      consumerIdentity: { available: true, reason: null },
    });
    mocks.entitlementFind.mockResolvedValue({ ...current, onlinePaymentsEnabled: true });

    await updateStoreEntitlement('tenant-1', 'store-1', { ...input, onlinePaymentsEnabled: true });
    expect(mocks.entitlementUpdate).toHaveBeenCalled();
  });

  it('recusa Conta do cliente quando o provedor de confirmação não está pronto', async () => {
    mocks.availability.mockReturnValue({
      onlinePayments: { available: true, reason: null },
      consumerIdentity: { available: false, reason: 'Sem provedor.' },
    });

    await expect(
      updateStoreEntitlement('tenant-1', 'store-1', { ...input, consumerIdentityEnabled: true }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it('não desliga a Fidelidade com programa ativo', async () => {
    const loyaltyOn = { ...input, consumerIdentityEnabled: true, loyaltyEnabled: true };
    mocks.entitlementFind.mockResolvedValue({ ...current, ...loyaltyOn });
    mocks.loyaltyProgramCount.mockResolvedValue(1);

    await expect(
      updateStoreEntitlement('tenant-1', 'store-1', { ...loyaltyOn, loyaltyEnabled: false }),
    ).rejects.toThrow('O programa de fidelidade está ativo');
    expect(mocks.loyaltyProgramCount).toHaveBeenCalledWith({
      where: { tenantId: 'tenant-1', storeId: 'store-1', isActive: true },
    });
    expect(mocks.entitlementUpdate).not.toHaveBeenCalled();
  });

  it('não desliga benefícios avançados enquanto um programa ativo usa desconto % ou brinde', async () => {
    const advancedOn = {
      ...input,
      consumerIdentityEnabled: true,
      loyaltyEnabled: true,
      loyaltyAdvancedRewardsEnabled: true,
    };
    mocks.entitlementFind.mockResolvedValue({ ...current, ...advancedOn });
    mocks.loyaltyProgramCount.mockResolvedValue(1);

    await expect(
      updateStoreEntitlement('tenant-1', 'store-1', {
        ...advancedOn,
        loyaltyAdvancedRewardsEnabled: false,
      }),
    ).rejects.toThrow('benefício avançado');
    expect(mocks.loyaltyProgramCount).toHaveBeenCalledWith({
      where: {
        tenantId: 'tenant-1',
        storeId: 'store-1',
        isActive: true,
        rewardType: { not: 'FIXED_DISCOUNT' },
      },
    });
  });

  it('desliga benefícios avançados quando o programa usa desconto fixo', async () => {
    const advancedOn = {
      ...input,
      consumerIdentityEnabled: true,
      loyaltyEnabled: true,
      loyaltyAdvancedRewardsEnabled: true,
    };
    mocks.entitlementFind.mockResolvedValue({ ...current, ...advancedOn });

    await updateStoreEntitlement('tenant-1', 'store-1', {
      ...advancedOn,
      loyaltyAdvancedRewardsEnabled: false,
    });
    expect(mocks.entitlementUpdate).toHaveBeenCalled();
  });
});
