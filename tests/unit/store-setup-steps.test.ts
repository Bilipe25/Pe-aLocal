import { describe, expect, it } from 'vitest';

import { buildSetupSteps, findSetupStepIndex, SETUP_STEPS } from '@/features/stores/setup-steps';

describe('assistente de configuração', () => {
  it('aponta o primeiro passo pendente e marca o progresso pela prontidão', () => {
    const result = buildSetupSteps({
      storeId: 'loja-1',
      issueCodes: ['OPENING_HOURS_REQUIRED', 'CATALOG_REQUIRED', 'BRAND_IMAGE_MISSING'],
      isReady: false,
      storeOpen: false,
    });

    expect(result.next?.key).toBe('hours');
    expect(result.next?.href).toBe('/dashboard/stores/loja-1/hours?setup=1');
    expect(result.steps.find((step) => step.key === 'general')?.done).toBe(true);
    expect(result.steps.find((step) => step.key === 'catalog')?.done).toBe(false);
    expect(result.steps.find((step) => step.key === 'open')?.done).toBe(false);
    // Só as etapas essenciais contam (as opcionais não pesam no número).
    expect(result.total).toBe(SETUP_STEPS.filter((step) => !step.optional).length);
    expect(result.completed).toBe(result.total - 3);
  });

  it('só conclui quando não há bloqueios e o recebimento está ligado', () => {
    const closed = buildSetupSteps({
      storeId: 'l',
      issueCodes: [],
      isReady: true,
      storeOpen: false,
    });
    expect(closed.next?.key).toBe('open');

    const open = buildSetupSteps({ storeId: 'l', issueCodes: [], isReady: true, storeOpen: true });
    expect(open.next).toBeNull();
    expect(open.completed).toBe(open.total);
  });

  it('sugere abrir antes de revisar a identidade visual e distingue entrega obrigatória', () => {
    const input = {
      storeId: 'a',
      storeOpen: false,
      isReady: true,
      issueCodes: ['DELIVERY_ZONE_REQUIRED', 'BRAND_IMAGE_MISSING'],
    };
    expect(buildSetupSteps(input).next?.key).toBe('open');
    expect(
      buildSetupSteps({ ...input, isReady: false, blockerCodes: ['DELIVERY_ZONE_REQUIRED'] }).next
        ?.key,
    ).toBe('delivery');
    expect(buildSetupSteps(input).steps.find((s) => s.key === 'payments')?.optional).toBe(true);
  });
  it('reconhece a tela atual, inclusive as que ficam fora de /stores', () => {
    expect(findSetupStepIndex('/dashboard/stores/loja-1/payments', 'loja-1')).toBe(
      SETUP_STEPS.findIndex((step) => step.key === 'payments'),
    );
    expect(findSetupStepIndex('/dashboard/delivery', 'loja-1')).toBe(
      SETUP_STEPS.findIndex((step) => step.key === 'delivery'),
    );
    expect(findSetupStepIndex('/dashboard/orders', 'loja-1')).toBe(-1);
  });
});
