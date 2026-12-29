import 'server-only';

import { getCloudflareContext } from '@opennextjs/cloudflare';

import { announcementTestSchema } from '@/schemas/announcement';
import { requireSuperAdmin } from '@/server/auth';
import { BusinessRuleError, NotFoundError, RateLimitError } from '@/server/errors';
import { getRateLimiter, RATE_LIMITS } from '@/server/rate-limit';
import { isDeployedRuntime } from '@/server/runtime-environment';
import { parseBillingInput } from '@/server/services/store-billing-transaction';
import { areStoreNotificationsEnabled } from '@/server/services/store-notification.service';

/** O aparelho de quem pediu não fica guardado: vai só até a tarefa que envia. */
export async function sendAnnouncementTest(raw: unknown, origin: string) {
  const session = await requireSuperAdmin();
  if (!areStoreNotificationsEnabled() || !getAnnouncementPushKey()) {
    throw new NotFoundError('Teste no celular');
  }
  const { title, message, subscription } = parseBillingInput(announcementTestSchema, raw);
  const limit = await getRateLimiter().check({
    identifier: `announcement-push-test:${session.userId}`,
    ...RATE_LIMITS.merchantPushTest,
    strict: isDeployedRuntime(),
  });
  if (limit.unavailable || !limit.allowed) {
    throw new RateLimitError('Aguarde um minuto antes de testar de novo.');
  }
  const { env } = await getCloudflareContext({ async: true });
  const worker = (env as CloudflareEnv & { ORDER_EVENTS_WORKER: Fetcher }).ORDER_EVENTS_WORKER;
  const response = await worker.fetch(
    'https://order-events.internal/internal/announcement-push/test',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ origin, subscription, title: `Teste: ${title}`, body: message }),
    },
  );
  if (!response.ok) {
    throw new BusinessRuleError('O aviso de teste não chegou ao aparelho. Tente de novo.');
  }
}

/** Nulo: o envio ao celular está desligado neste ambiente. */
export function getAnnouncementPushKey() {
  return String(process.env.MERCHANT_WEB_PUSH_ENABLED) === 'true'
    ? (process.env.WEB_PUSH_VAPID_PUBLIC_KEY?.trim() ?? null) || null
    : null;
}
