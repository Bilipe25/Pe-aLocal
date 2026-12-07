import { describe, expect, it } from 'vitest';

import { STORE_PLANS, detectStorePlan, storePlanLabel } from '@/domain/entitlements/plans';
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
});
