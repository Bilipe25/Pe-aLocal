import { z } from 'zod';

import { errorToResponse, RateLimitError, ValidationError } from '@/server/errors';
import { getRateLimiter, RATE_LIMITS } from '@/server/rate-limit';
import {
  getPublicClientAddress,
  hashPublicRateLimitValue,
} from '@/server/rate-limit/public-identifiers';
import { isDeployedRuntime } from '@/server/runtime-environment';
import { orderReviewInputSchema, submitOrderReview } from '@/server/services/order-review.service';

const requestSchema = z.object({
  token: z.string().uuid(),
  storeSlug: z.string().trim().min(1).max(120),
});

const PRIVATE_HEADERS = {
  'Cache-Control': 'private, no-store, max-age=0',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'Cross-Origin-Resource-Policy': 'same-origin',
};
const MAX_BODY_BYTES = 4_096;

function responseError(error: unknown) {
  const response = errorToResponse(error);
  for (const [key, value] of Object.entries(PRIVATE_HEADERS)) response.headers.set(key, value);
  return response;
}

function assertMutationRequest(request: Request) {
  if (request.headers.get('sec-fetch-site') === 'cross-site') {
    throw new ValidationError('Requisição inválida.');
  }
  const origin = request.headers.get('origin');
  if (
    (isDeployedRuntime() && !origin) ||
    (origin && new URL(origin).origin !== new URL(request.url).origin)
  ) {
    throw new ValidationError('Origem inválida.');
  }
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
    throw new ValidationError('Conteúdo inválido.');
  }
  if (Number(request.headers.get('content-length') ?? '0') > MAX_BODY_BYTES) {
    throw new ValidationError('Conteúdo muito grande.');
  }
}

async function readLimitedJson(request: Request): Promise<unknown> {
  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > MAX_BODY_BYTES) {
    throw new ValidationError('Conteúdo muito grande.');
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new ValidationError('Conteúdo inválido.');
  }
}

async function assertRateLimit(request: Request, token: string) {
  const [clientKey, tokenKey] = await Promise.all([
    hashPublicRateLimitValue('tracking-review-ip', getPublicClientAddress(request)),
    hashPublicRateLimitValue('tracking-review-token', token),
  ]);
  const limiter = getRateLimiter();
  const [byIp, byToken] = await Promise.all([
    limiter.check({
      identifier: `tracking-review-ip:${clientKey}`,
      ...RATE_LIMITS.publicOrderReviewByIp,
      strict: isDeployedRuntime(),
    }),
    limiter.check({
      identifier: `tracking-review-token:${tokenKey}`,
      ...RATE_LIMITS.publicOrderReviewByToken,
      strict: isDeployedRuntime(),
    }),
  ]);
  if (byIp.unavailable || byToken.unavailable || !byIp.allowed || !byToken.allowed) {
    throw new RateLimitError('Muitas tentativas em sequência. Aguarde um minuto.');
  }
}

/** Avaliação do pedido pelo cliente, a partir do link de acompanhamento. */
export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  try {
    const parsed = requestSchema.safeParse({
      token: (await params).token,
      storeSlug: new URL(request.url).searchParams.get('storeSlug'),
    });
    if (!parsed.success) throw new ValidationError('Acompanhamento inválido.');
    assertMutationRequest(request);
    await assertRateLimit(request, parsed.data.token);
    const body = orderReviewInputSchema.safeParse(await readLimitedJson(request));
    if (!body.success) {
      throw new ValidationError(body.error.issues[0]?.message ?? 'Avaliação inválida.');
    }
    const review = await submitOrderReview({
      publicToken: parsed.data.token,
      storeSlug: parsed.data.storeSlug,
      rating: body.data.rating,
      comment: body.data.comment,
    });
    return Response.json(review, { status: 201, headers: PRIVATE_HEADERS });
  } catch (error) {
    return responseError(error);
  }
}
