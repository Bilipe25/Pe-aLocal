import 'server-only';

import type { EntitlementEnvironmentAvailability } from '@/domain/entitlements/availability';
import { getMercadoPagoOperationalReadiness } from '@/lib/mercado-pago/config';
import { isConsumerVerificationReady } from '@/server/consumer-verification/provider';
import { isDeployedRuntime } from '@/server/runtime-environment';

/** O que, entre os recursos de plano, este ambiente consegue entregar de fato. */
export function getEntitlementEnvironmentAvailability(): EntitlementEnvironmentAvailability {
  const mercadoPago = getMercadoPagoOperationalReadiness();
  const onlinePaymentsAvailable = mercadoPago.rolloutEnabled && mercadoPago.configurationReady;
  // Fora do ambiente publicado, a confirmação de acesso usa o modo local de teste.
  const consumerIdentityAvailable = !isDeployedRuntime() || isConsumerVerificationReady();

  return {
    onlinePayments: {
      available: onlinePaymentsAvailable,
      reason: onlinePaymentsAvailable
        ? null
        : mercadoPago.rolloutEnabled
          ? 'A integração com o Mercado Pago está incompleta neste ambiente.'
          : 'O Pix automático (Mercado Pago) ainda não está ligado na plataforma.',
    },
    consumerIdentity: {
      available: consumerIdentityAvailable,
      reason: consumerIdentityAvailable
        ? null
        : 'O provedor de confirmação de acesso (e-mail/SMS) não está configurado neste ambiente.',
    },
  };
}
