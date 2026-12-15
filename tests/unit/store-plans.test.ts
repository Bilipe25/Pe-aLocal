import { describe, expect, it } from 'vitest';

import {
  STORE_PLANS,
  detectStorePlan,
  resolveStorePlanEntitlement,
  storePlanLabel,
} from '@/domain/entitlements/plans';
import { storeEntitlementInputSchema } from '@/schemas/store-entitlement';
import { DEFAULT_STORE_ENTITLEMENT } from '@/server/repositories/store-entitlement.repository';

describe('planos da plataforma', () => {
  it('todo plano passa na validação de recursos do servidor', () => {
    for (const plan of Object.values(STORE_PLANS)) {
      expect(storeEntitlementInputSchema.safeParse(plan.entitlement).success).toBe(true);
    }
  });

  it('loja recém-criada é reconhecida como Essencial', () => {
    expect(detectStorePlan(DEFAULT_STORE_ENTITLEMENT)).toBe('ESSENTIAL');
  });

  it('reconhece o plano mesmo com a ordem dos layouts diferente', () => {
    const entitlement = {
      ...STORE_PLANS.PROFESSIONAL.entitlement,
      allowedLayoutTemplates: [
        ...STORE_PLANS.PROFESSIONAL.entitlement.allowedLayoutTemplates,
      ].reverse(),
    };
    expect(detectStorePlan(entitlement)).toBe('PROFESSIONAL');
  });

  it('qualquer ajuste fino vira Personalizado', () => {
    expect(storePlanLabel({ ...STORE_PLANS.COMPLETE.entitlement, maxBanners: 3 })).toBe(
      'Personalizado',
    );
    expect(storePlanLabel(null)).toBe('Sem recursos definidos');
  });

  it('plano aplicado num ambiente sem Pix automático deixa o recurso desligado', () => {
    const { entitlement, skipped } = resolveStorePlanEntitlement('COMPLETE', [
      'onlinePaymentsEnabled',
    ]);
    expect(entitlement.onlinePaymentsEnabled).toBe(false);
    expect(skipped).toContain('onlinePaymentsEnabled');
    expect(entitlement.kdsEnabled).toBe(true);
  });

  it('sem Conta do cliente, desliga também o que depende dela', () => {
    const { entitlement, skipped } = resolveStorePlanEntitlement('COMPLETE', [
      'consumerIdentityEnabled',
    ]);
    expect(entitlement.consumerIdentityEnabled).toBe(false);
    expect(entitlement.loyaltyEnabled).toBe(false);
    expect(entitlement.loyaltyAdvancedRewardsEnabled).toBe(false);
    expect(entitlement.customerRelationshipEnabled).toBe(false);
    expect(skipped).toEqual(expect.arrayContaining(['consumerIdentityEnabled', 'loyaltyEnabled']));
  });

  it('reconhece o plano aplicado com recursos indisponíveis no ambiente', () => {
    const unavailable = ['onlinePaymentsEnabled'] as const;
    const { entitlement } = resolveStorePlanEntitlement('COMPLETE', [...unavailable]);
    expect(detectStorePlan(entitlement)).toBeNull();
    expect(detectStorePlan(entitlement, [...unavailable])).toBe('COMPLETE');
    expect(storePlanLabel(entitlement, [...unavailable])).toBe(STORE_PLANS.COMPLETE.label);
  });

  it('padrão de loja nova é o Essencial', () => {
    expect(DEFAULT_STORE_ENTITLEMENT).toMatchObject(STORE_PLANS.ESSENTIAL.entitlement);
  });
});
