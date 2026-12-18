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

const TIER_LABELS: Record<AiPlanTier, string> = {
  ESSENTIAL: 'Essencial',
  PROFESSIONAL: 'Profissional',
  COMPLETE: 'Completo',
};

/** Próxima faixa com mais IA por dia (para o convite de troca de plano). */
export function aiQuotaUpgrade(limit: number): { planLabel: string; limit: number } | null {
  const tiers = Object.entries(AI_DAILY_LIMITS) as Array<[AiPlanTier, number]>;
  const next = tiers.find(([, tierLimit]) => tierLimit > limit);
  return next ? { planLabel: TIER_LABELS[next[0]], limit: next[1] } : null;
}

/** Nível da cota para a cor do medidor. */
export function aiQuotaLevel(remaining: number, limit: number): 'ok' | 'low' | 'out' {
  if (remaining <= 0) return 'out';
  return remaining <= Math.max(2, Math.ceil(limit * 0.2)) ? 'low' : 'ok';
}
