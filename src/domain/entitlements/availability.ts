import type { StorePlanEntitlement } from '@/domain/entitlements/plans';

/**
 * Recursos que dependem de integração da plataforma. Mesmo concedidos à loja,
 * só funcionam quando o ambiente está pronto; o super admin precisa ver isso
 * antes de ligar.
 */
export interface EntitlementEnvironmentAvailability {
  onlinePayments: { available: boolean; reason: string | null };
  consumerIdentity: { available: boolean; reason: string | null };
}

export const ENVIRONMENT_DEPENDENT_FIELDS = {
  onlinePayments: 'onlinePaymentsEnabled',
  consumerIdentity: 'consumerIdentityEnabled',
} as const satisfies Record<keyof EntitlementEnvironmentAvailability, keyof StorePlanEntitlement>;

export function unavailableEntitlementFields(
  availability: EntitlementEnvironmentAvailability,
): (keyof StorePlanEntitlement)[] {
  return (Object.keys(ENVIRONMENT_DEPENDENT_FIELDS) as (keyof EntitlementEnvironmentAvailability)[])
    .filter((key) => !availability[key].available)
    .map((key) => ENVIRONMENT_DEPENDENT_FIELDS[key]);
}

export const FULLY_AVAILABLE_ENVIRONMENT: EntitlementEnvironmentAvailability = {
  onlinePayments: { available: true, reason: null },
  consumerIdentity: { available: true, reason: null },
};
