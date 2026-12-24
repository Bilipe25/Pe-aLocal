import { describe, expect, it } from 'vitest';

import {
  featurePlanHint,
  minimumPlanForFeature,
  planUpgradeWhatsappHref,
  upgradeOptions,
} from '@/domain/entitlements/plan-upgrade';
import { STORE_FEATURE_DEFINITIONS } from '@/domain/entitlements/store-features';

const prices = { ESSENTIAL: 3000, PROFESSIONAL: 4000, COMPLETE: 5000 };

describe('troca de plano pelo lojista', () => {
  it('aponta o primeiro plano que libera cada recurso', () => {
    expect(minimumPlanForFeature('kds')?.key).toBe('PROFESSIONAL');
    expect(minimumPlanForFeature('pos')?.key).toBe('PROFESSIONAL');
    expect(minimumPlanForFeature('loyalty')?.key).toBe('COMPLETE');
    expect(minimumPlanForFeature('consumerIdentity')?.key).toBe('COMPLETE');
    expect(minimumPlanForFeature('orderPrinting')?.key).toBe('PROFESSIONAL');
  });

  it('mostra plano e diferença de preço', () => {
    expect(featurePlanHint('kds', 3000, prices)).toBe('no Profissional · +R$ 10/mês');
    expect(featurePlanHint('loyalty', 3000, prices)).toBe('no Completo · +R$ 20/mês');
    // Plano atual desconhecido (personalizado): mostra o preço cheio.
    expect(featurePlanHint('kds', null, prices)).toBe('no Profissional · R$ 40/mês');
  });

  it('oferece só os planos acima do atual', () => {
    expect(upgradeOptions('ESSENTIAL').map((plan) => plan.key)).toEqual([
      'PROFESSIONAL',
      'COMPLETE',
    ]);
    expect(upgradeOptions('COMPLETE')).toEqual([]);
    // Plano personalizado: só os planos que liberam o que falta.
    expect(upgradeOptions(null, ['loyalty']).map((plan) => plan.key)).toEqual(['COMPLETE']);
    expect(upgradeOptions(null, ['kds']).map((plan) => plan.key)).toEqual([
      'PROFESSIONAL',
      'COMPLETE',
    ]);
  });

  it('abre o WhatsApp do suporte com o pedido escrito', () => {
    const href = planUpgradeWhatsappHref({
      storeName: 'Burger do Zé',
      targetPlan: 'PROFESSIONAL',
      featureLabel: 'Tela da cozinha',
    });
    expect(href).toMatch(/^https:\/\/wa\.me\/\d+\?text=/);
    expect(decodeURIComponent(href.split('text=')[1]!)).toBe(
      'Olá! Quero mudar a loja Burger do Zé para o plano Profissional para usar Tela da cozinha.',
    );
  });

  it('não mostra nomes internos ao lojista', () => {
    for (const feature of Object.values(STORE_FEATURE_DEFINITIONS)) {
      expect(`${feature.label} ${feature.description}`).not.toMatch(/\b(V1|V2|SLA|KDS)\b/);
    }
  });
});
