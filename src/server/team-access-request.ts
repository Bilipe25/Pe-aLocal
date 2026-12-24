import 'server-only';

import { RateLimitError, ValidationError } from '@/server/errors';
import { getRateLimiter, RATE_LIMITS } from '@/server/rate-limit';
import { getPublicClientAddress } from '@/server/rate-limit/public-identifiers';

/**
 * Entrada comum das rotas de convite e PIN. São rotas, e não Server Actions,
 * porque o Next.js escreve no log os argumentos das ações em desenvolvimento.
 */
export async function readTeamAccessRequest(request: Request) {
  const ipAddress = getPublicClientAddress(request);
  const { allowed } = await getRateLimiter().check({
    identifier: `team-access-ip:${ipAddress}`,
    ...RATE_LIMITS.teamAccessByIp,
  });
  if (!allowed) throw new RateLimitError('Muitas tentativas. Aguarde um minuto e tente de novo.');
  // Um formulário de outro site não consegue enviar JSON sem permissão do navegador.
  if (!request.headers.get('content-type')?.includes('application/json')) {
    throw new ValidationError('Corpo da requisição inválido.');
  }
  return {
    body: (await request.json().catch(() => null)) as unknown,
    meta: { ipAddress, userAgent: request.headers.get('user-agent') ?? undefined },
  };
}

export const PRIVATE_HEADERS = { 'Cache-Control': 'private, no-store' };
