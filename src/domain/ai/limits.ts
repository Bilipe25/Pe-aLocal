// =============================================================================
// Cota diária do assistente por loja
// =============================================================================
//
// A franquia gratuita do Workers AI é da conta inteira, então cada loja tem um
// limite diário de usos conforme o plano. O dia é o da loja (fuso dela).

export type AiPlanTier = 'ESSENTIAL' | 'PROFESSIONAL' | 'COMPLETE';

export const AI_DAILY_LIMITS: Record<AiPlanTier, number> = {
  ESSENTIAL: 10,
  PROFESSIONAL: 30,
  COMPLETE: 60,
};

interface AiTierEntitlement {
  advancedReportsEnabled?: boolean | null;
  posEnabled?: boolean | null;
  loyaltyEnabled?: boolean | null;
  customerRelationshipEnabled?: boolean | null;
}

/**
 * Faixa da loja pelos recursos que ela tem (também cobre planos
 * personalizados): fidelidade/relacionamento = Completo; relatórios ou PDV =
 * Profissional; o resto = Essencial.
 */
export function aiPlanTier(entitlement: AiTierEntitlement | null | undefined): AiPlanTier {
  if (entitlement?.loyaltyEnabled || entitlement?.customerRelationshipEnabled) return 'COMPLETE';
  if (entitlement?.advancedReportsEnabled || entitlement?.posEnabled) return 'PROFESSIONAL';
  return 'ESSENTIAL';
}

export function aiDailyLimit(entitlement: AiTierEntitlement | null | undefined): number {
  return AI_DAILY_LIMITS[aiPlanTier(entitlement)];
}
