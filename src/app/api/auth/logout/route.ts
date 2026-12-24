import { logout } from '@/server/services/auth.service';
import { errorToResponse } from '@/server/errors';
import { requireAuthenticatedUser } from '@/server/auth';
import {
  clearMerchantPushDeviceCookie,
  releaseMerchantPushDevice,
} from '@/server/services/store-staff-push-subscription.service';

/**
 * POST /api/auth/logout
 *
 * Revoga a sessão e remove o cookie.
 */
export async function POST(request: Request) {
  try {
    let session: Awaited<ReturnType<typeof requireAuthenticatedUser>> | null = null;
    try {
      session = await requireAuthenticatedUser();
    } catch {
      // O logout continua idempotente quando a sessÃ£o jÃ¡ expirou.
    }
    if (session) await releaseMerchantPushDevice(session.userId);
    else await clearMerchantPushDeviceCookie();
    await logout();

    if (request.headers.get('accept')?.includes('text/html')) {
      return Response.redirect(new URL('/login', request.url), 303);
    }

    return Response.json(
      { message: 'Logout realizado com sucesso.' },
      { status: 200, headers: { 'Cache-Control': 'private, no-store' } },
    );
  } catch (error) {
    return errorToResponse(error);
  }
}
