import { z } from 'zod';

import { errorToResponse, ValidationError } from '@/server/errors';
import { findPosSubmission } from '@/server/services/pos-submission.service';

const querySchema = z.object({ store: z.guid(), key: z.uuid() });

/** GET /api/dashboard/pos-submissions?store=&key=: um envio do PDV sem resposta virou pedido? */
export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const parsed = querySchema.safeParse(Object.fromEntries(searchParams));
    if (!parsed.success) throw new ValidationError('Envio inválido.');
    const result = await findPosSubmission({ storeId: parsed.data.store, key: parsed.data.key });
    return Response.json(result, {
      headers: { 'Cache-Control': 'private, no-store, max-age=0' },
    });
  } catch (error) {
    return errorToResponse(error);
  }
}
