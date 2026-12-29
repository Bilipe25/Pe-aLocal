import { z } from 'zod';
import { getPublicStoreScopeBySlug } from '@/server/queries/public-store';
import { eligibleMenuBannerTargets, previewMenuEnabled } from '@/server/queries/public-banners';
import { getPublicStoreAvailabilityInputForTenant } from '@/server/services/store-availability.service';
import { getRateLimiter, RATE_LIMITS } from '@/server/rate-limit';
import { isDeployedRuntime } from '@/server/runtime-environment';
import { saveTap, linkOrder, metricsEnabled, tapTag } from '@/server/repositories/banner-metrics';

const event = z.discriminatedUnion('type', [
  z
    .object({
      type: z.literal('tap'),
      bannerId: z.string().uuid(),
      tag: z.string().length(64),
      table: z.boolean(),
    })
    .strict(),
  z
    .object({
      type: z.literal('order'),
      receipts: z.array(z.string().uuid()).min(1).max(12),
      token: z.string().uuid(),
    })
    .strict(),
]);
async function parseEvent(request: Request) {
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') return;
  const reader = request.body?.getReader();
  if (!reader) return;
  const bytes = new Uint8Array(1024);
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (size + value.length > bytes.length) {
      await reader.cancel();
      return;
    }
    bytes.set(value, size);
    size += value.length;
  }
  return event.parse(JSON.parse(new TextDecoder().decode(bytes.subarray(0, size))));
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ storeSlug: string }> },
) {
  const headers = { 'Cache-Control': 'no-store' };
  const empty = new Response(null, { status: 204, headers });
  try {
    if (
      !metricsEnabled() ||
      !previewMenuEnabled() ||
      request.headers.get('sec-fetch-site') === 'cross-site'
    )
      return empty;
    const data = await parseEvent(request);
    if (!data) return empty;
    const store = await getPublicStoreScopeBySlug((await params).storeSlug);
    if (!store) return empty;
    const scope = { tenantId: store.tenantId, storeId: store.id };
    const limit = await getRateLimiter().check({
      identifier: 'banner-' + data.type + ':' + store.id,
      ...RATE_LIMITS.checkoutQuote,
      strict: isDeployedRuntime(),
    });
    if (!limit.allowed || limit.unavailable) return empty;
    if (data.type === 'order') {
      await linkOrder(scope, data.receipts, data.token);
      return empty;
    }
    const input = await getPublicStoreAvailabilityInputForTenant(store.tenantId, store.id);
    const versions = new Map<string, number>();
    const targets = await eligibleMenuBannerTargets(
      scope,
      input,
      data.table ? 'DINE_IN' : undefined,
      versions,
    );
    const target = targets.find((t) => t.id === data.bannerId);
    const version = versions.get(data.bannerId);
    if (!target || version == null || tapTag(target.id, version) !== data.tag) return empty;
    const receipt = await saveTap(scope, target.id, version, data.table);
    if (receipt && target.kind !== 'NOTICE') return Response.json({ receipt }, { headers });
  } catch {
    /* Não registrar o corpo, o token nem os recibos. */
  }
  return empty;
}
