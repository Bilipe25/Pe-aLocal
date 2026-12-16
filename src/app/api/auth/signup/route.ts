import type { NextRequest } from 'next/server';

import { errorToResponse, ValidationError } from '@/server/errors';
import { requestSelfSignup } from '@/server/services/self-signup.service';

/**
 * POST /api/auth/signup
 *
 * Cria a conta do proprietário e envia o e-mail de confirmação. A loja só é
 * criada depois que o e-mail for confirmado (`/auth/concluir-cadastro`).
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return errorToResponse(new ValidationError('Corpo da requisição inválido.'));
    }
    const ipAddress =
      request.headers.get('cf-connecting-ip') ??
      request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ??
      null;
    const appUrl = process.env.APP_URL ?? request.nextUrl.origin;
    const result = await requestSelfSignup(body, { ipAddress, appUrl });
    return Response.json(
      { email: result.email },
      { status: 202, headers: { 'Cache-Control': 'private, no-store' } },
    );
  } catch (error) {
    return errorToResponse(error);
  }
}
