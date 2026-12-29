import { legacyBannerFilter } from '@/server/banners/rollout';
import { Prisma } from '@prisma/client';

import { assertCustomizationEntitlement } from '@/features/customization/entitlements';
import { migrateCustomizationToCurrentVersion } from '@/features/customization/domain/migrations';
import {
  storeEntitlementInputSchema,
  type StoreEntitlementInput,
} from '@/schemas/store-entitlement';
import { requireSuperAdminStoreAccess } from '@/server/auth';
import { getDb } from '@/server/database/client';
import { ConflictError, ValidationError } from '@/server/errors';
import { isDeployedRuntime } from '@/server/runtime-environment';
import { getEntitlementEnvironmentAvailability } from '@/server/services/entitlement-availability';
import {
  ensureStoreEntitlement,
  entitlementSelect,
  lockStoreEntitlement,
} from '@/server/repositories/store-entitlement.repository';

export async function getAdminStoreEntitlement(tenantId: string, storeId: string) {
  await requireSuperAdminStoreAccess(tenantId, storeId);
  return ensureStoreEntitlement(tenantId, storeId);
}

function parseCustomization(value: Prisma.JsonValue | null) {
  if (value === null) return null;
  try {
    return migrateCustomizationToCurrentVersion(value);
  } catch {
    throw new ValidationError(
      'A configuração atual da loja precisa ser corrigida antes dos limites.',
    );
  }
}

export async function updateStoreEntitlement(
  tenantId: string,
  storeId: string,
  rawInput: StoreEntitlementInput,
) {
  const context = await requireSuperAdminStoreAccess(tenantId, storeId);
  const parsed = storeEntitlementInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(
      'Os limites informados são inválidos.',
      parsed.error.issues.map((issue) => ({
        field: issue.path.join('.'),
        message: issue.message,
      })),
    );
  }
  await ensureStoreEntitlement(tenantId, storeId);
  const availability = getEntitlementEnvironmentAvailability();
  if (parsed.data.consumerIdentityEnabled && !availability.consumerIdentity.available) {
    throw new ValidationError(
      'Configure e valide o provedor de confirmação antes de ativar Conta do cliente.',
    );
  }

  return getDb().$transaction(async (tx) => {
    const locked = await lockStoreEntitlement(tx, tenantId, storeId);
    if (!locked) throw new ConflictError('Os limites da loja não estão disponíveis.');
    const current = await tx.storeEntitlement.findUniqueOrThrow({
      where: { storeId },
      select: entitlementSelect,
    });
    // Pix automático: não liga uma capacidade nova que o ambiente publicado não
    // consegue entregar. Quem já tinha continua com ela (volta a funcionar
    // quando a integração for ligada).
    if (
      parsed.data.onlinePaymentsEnabled &&
      !current.onlinePaymentsEnabled &&
      isDeployedRuntime() &&
      !availability.onlinePayments.available
    ) {
      throw new ValidationError(
        `Pagamento online indisponível neste ambiente: ${availability.onlinePayments.reason}`,
      );
    }
    const [assets, bannerCount, scheduledBannerCount, customDomainCount, customization] =
      await Promise.all([
        tx.storeAsset.aggregate({
          where: { tenantId, storeId, status: 'ACTIVE', deletedAt: null },
          _count: { id: true },
          _sum: { sizeBytes: true },
        }),
        tx.storeBanner.count({ where: { tenantId, storeId, ...legacyBannerFilter() } }),
        tx.storeBanner.count({
          where: {
            tenantId,
            storeId,
            ...legacyBannerFilter(),
            OR: [{ startsAt: { not: null } }, { endsAt: { not: null } }],
          },
        }),
        tx.storeDomain.count({
          where: { tenantId, storeId, domainType: 'CUSTOM', status: { not: 'DISABLED' } },
        }),
        tx.storeCustomization.findUnique({
          where: { storeId },
          select: { publishedConfig: true, draftConfig: true },
        }),
      ]);

    const usedAssetCount = assets._count.id;
    const usedStorageBytes = assets._sum.sizeBytes ?? 0;
    if (parsed.data.maxAssetCount < usedAssetCount) {
      throw new ValidationError(
        `A loja já tem ${usedAssetCount} imagens ativas. Aumente o limite ou remova imagens antes.`,
      );
    }
    if (parsed.data.maxAssetStorageBytes < usedStorageBytes) {
      throw new ValidationError(
        `A loja já usa ${(usedStorageBytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB de armazenamento. Aumente o limite ou remova imagens antes.`,
      );
    }
    if (parsed.data.maxBanners < bannerCount) {
      throw new ValidationError(`A loja já possui ${bannerCount} banners cadastrados.`);
    }
    if (!parsed.data.scheduledBannersEnabled && scheduledBannerCount > 0) {
      throw new ValidationError(
        'Remova os agendamentos existentes antes de desabilitar o recurso.',
      );
    }
    if (!parsed.data.customDomainEnabled && customDomainCount > 0) {
      throw new ValidationError('Desabilite os domínios personalizados existentes primeiro.');
    }

    // Fidelidade: não desliga por baixo de um programa ou campanha em andamento.
    // A loja (ou o suporte) pausa primeiro; assim o cliente não perde o
    // progresso em silêncio e o programa não continua emitindo um tipo de
    // benefício que o plano não cobre mais.
    const turningOffLoyalty = current.loyaltyEnabled && !parsed.data.loyaltyEnabled;
    const turningOffAdvanced =
      current.loyaltyAdvancedRewardsEnabled && !parsed.data.loyaltyAdvancedRewardsEnabled;
    if (turningOffLoyalty || turningOffAdvanced) {
      const advancedOnly = !turningOffLoyalty;
      const rewardFilter = advancedOnly ? { rewardType: { not: 'FIXED_DISCOUNT' as const } } : {};
      const [activePrograms, activeCampaigns] = await Promise.all([
        tx.loyaltyProgram.count({ where: { tenantId, storeId, isActive: true, ...rewardFilter } }),
        tx.customerReturnCampaign.count({
          where: {
            tenantId,
            storeId,
            status: 'ACTIVE',
            endsAt: { gt: new Date() },
            ...rewardFilter,
          },
        }),
      ]);
      if (activePrograms > 0) {
        throw new ValidationError(
          advancedOnly
            ? 'O programa de fidelidade ativo usa um benefício avançado. Peça à loja para trocar por desconto fixo ou pausar o programa antes.'
            : 'O programa de fidelidade está ativo. Peça à loja para pausá-lo antes de desligar a Fidelidade.',
        );
      }
      if (activeCampaigns > 0) {
        throw new ValidationError(
          advancedOnly
            ? 'Há campanha de volta em andamento com benefício avançado. Aguarde terminar ou encerre-a antes.'
            : 'Há campanha de volta em andamento com benefício de fidelidade. Aguarde terminar ou encerre-a antes.',
        );
      }
    }

    const published = customization ? parseCustomization(customization.publishedConfig) : null;
    const draft = customization ? parseCustomization(customization.draftConfig) : null;
    if (published) assertCustomizationEntitlement(published, parsed.data);
    if (draft) assertCustomizationEntitlement(draft, parsed.data);

    const [databaseClock] = await tx.$queryRaw<{ now: Date }[]>(
      Prisma.sql`SELECT CURRENT_TIMESTAMP AS "now"`,
    );
    const operationalSlaEnabledAt = parsed.data.operationalSlaEnabled
      ? current.operationalSlaEnabled
        ? current.operationalSlaEnabledAt
        : (databaseClock?.now ?? new Date())
      : null;

    const updated = await tx.storeEntitlement.update({
      where: { storeId },
      data: { ...parsed.data, operationalSlaEnabledAt },
      select: entitlementSelect,
    });
    if (current.operationalSlaEnabled && !parsed.data.operationalSlaEnabled) {
      const disabledAt = databaseClock?.now ?? new Date();
      await tx.orderOperationalSlaDelivery.updateMany({
        where: {
          tenantId,
          storeId,
          status: { in: ['PENDING', 'PROCESSING'] },
        },
        data: {
          status: 'SKIPPED',
          failedAt: disabledAt,
          lockedAt: null,
          lockToken: null,
          lastError: 'operational_sla_disabled',
        },
      });
      await tx.orderOperationalSlaAlert.updateMany({
        where: { tenantId, storeId, resolvedAt: null },
        data: { resolvedAt: disabledAt },
      });
    }
    await tx.auditLog.create({
      data: {
        tenantId,
        storeId,
        userId: context.session.userId,
        action: 'ENTITLEMENT_UPDATED',
        entity: 'StoreEntitlement',
        entityId: updated.id,
        metadata: {
          previous: {
            maxAssetCount: current.maxAssetCount,
            maxAssetStorageBytes: current.maxAssetStorageBytes,
            maxBanners: current.maxBanners,
            allowedLayoutTemplates: current.allowedLayoutTemplates,
            allowedVisualPresets: current.allowedVisualPresets,
            advancedTypographyEnabled: current.advancedTypographyEnabled,
            customDomainEnabled: current.customDomainEnabled,
            platformBrandingRemovalEnabled: current.platformBrandingRemovalEnabled,
            scheduledBannersEnabled: current.scheduledBannersEnabled,
            onlinePaymentsEnabled: current.onlinePaymentsEnabled,
            operationalSlaEnabled: current.operationalSlaEnabled,
            operationalSlaEnabledAt: current.operationalSlaEnabledAt?.toISOString() ?? null,
            kdsEnabled: current.kdsEnabled,
            advancedReportsEnabled: current.advancedReportsEnabled,
            orderPrintingEnabled: current.orderPrintingEnabled,
            dineInQrEnabled: current.dineInQrEnabled,
            combosPromotionsEnabled: current.combosPromotionsEnabled,
            posEnabled: current.posEnabled,
            consumerIdentityEnabled: current.consumerIdentityEnabled,
            consumerConvenienceV2Enabled: current.consumerConvenienceV2Enabled,
            loyaltyEnabled: current.loyaltyEnabled,
            loyaltyAdvancedRewardsEnabled: current.loyaltyAdvancedRewardsEnabled,
            customerRelationshipEnabled: current.customerRelationshipEnabled,
          },
          next: {
            ...parsed.data,
            operationalSlaEnabledAt: operationalSlaEnabledAt?.toISOString() ?? null,
          },
        },
      },
    });
    return { entitlement: updated, storeSlug: context.store.slug };
  });
}
