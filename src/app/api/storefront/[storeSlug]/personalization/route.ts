import { z } from 'zod';

import { slugSchema } from '@/schemas/store';
import { errorToResponse, NotFoundError, ValidationError } from '@/server/errors';
import { applyConsumerHeaders } from '@/server/http/consumer-route';
import { getPublicStoreSnapshotBySlug } from '@/server/queries/public-store';
import { getRecentOrdersForCurrentDevice } from '@/server/queries/recent-orders';
import { CONSUMER_SESSION_COOKIE, readCookieHeader } from '@/server/services/consumer-auth.service';
import { getConsumerRepurchaseShortcuts } from '@/server/services/consumer-repurchase.service';

export const dynamic = 'force-dynamic';

const paramsSchema = z.object({ storeSlug: slugSchema }).strict();

/**
 * Atalhos pessoais da vitrine (repetir pedido). Ficam fora da página do
 * catálogo para que ela possa ser estática: a página não lê cookies, e esta
 * rota privada responde só ao navegador que tem a sessão ou o dispositivo.
 */
export async function GET(request: Request, context: { params: Promise<{ storeSlug: string }> }) {
  try {
    if (request.headers.get('sec-fetch-site') === 'cross-site') throw new ValidationError();
    const params = paramsSchema.safeParse(await context.params);
    if (!params.success) throw new ValidationError();
    const store = await getPublicStoreSnapshotBySlug(params.data.storeSlug);
    if (!store) throw new NotFoundError('Loja');

    const shortcuts = await getConsumerRepurchaseShortcuts({
      storeSlug: store.slug,
      sessionToken: readCookieHeader(request, CONSUMER_SESSION_COOKIE),
    }).catch(() => null);
    if (shortcuts && (shortcuts.usual || shortcuts.frequent.length > 0)) {
      return applyConsumerHeaders(Response.json({ kind: 'shortcuts', shortcuts }));
    }

    const orders = await getRecentOrdersForCurrentDevice({
      tenantId: store.tenantId,
      storeId: store.id,
      enabled: store.settings?.showRecentPurchasesSection ?? true,
    }).catch(() => []);
    if (orders.length > 0) {
      return applyConsumerHeaders(Response.json({ kind: 'recent', orders }));
    }
    return applyConsumerHeaders(Response.json({ kind: 'none' }));
  } catch (error) {
    return applyConsumerHeaders(errorToResponse(error));
  }
}
