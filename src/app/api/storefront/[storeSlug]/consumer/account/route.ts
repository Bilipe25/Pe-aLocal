import { NextResponse } from 'next/server';
import { z } from 'zod';

import { slugSchema } from '@/schemas/store';
import { errorToResponse, ValidationError } from '@/server/errors';
import {
  applyConsumerHeaders,
  assertConsumerMutationRequest,
  readConsumerJson,
} from '@/server/http/consumer-route';
import { deleteConsumerAccount } from '@/server/services/consumer-account.service';
import {
  clearConsumerSessionCookieOptions,
  CONSUMER_SESSION_COOKIE,
  readCookieHeader,
} from '@/server/services/consumer-auth.service';

export const dynamic = 'force-dynamic';

const paramsSchema = z.object({ storeSlug: slugSchema }).strict();
const deleteSchema = z.object({ confirm: z.literal('EXCLUIR') }).strict();

export async function DELETE(
  request: Request,
  context: { params: Promise<{ storeSlug: string }> },
) {
  try {
    assertConsumerMutationRequest(request);
    const params = paramsSchema.safeParse(await context.params);
    const body = deleteSchema.safeParse(await readConsumerJson(request));
    if (!params.success || !body.success) throw new ValidationError();
    await deleteConsumerAccount({
      storeSlug: params.data.storeSlug,
      sessionToken: readCookieHeader(request, CONSUMER_SESSION_COOKIE),
    });
    const response = NextResponse.json({ success: true });
    response.cookies.set(CONSUMER_SESSION_COOKIE, '', clearConsumerSessionCookieOptions());
    return applyConsumerHeaders(response);
  } catch (error) {
    return applyConsumerHeaders(errorToResponse(error));
  }
}
