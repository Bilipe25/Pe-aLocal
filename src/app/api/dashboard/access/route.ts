import { requireTenantMember } from '@/server/auth';
import { errorToResponse } from '@/server/errors';
import { tenantAccessScope } from '@/server/permissions';

const PRIVATE_HEADERS = { 'Cache-Control': 'private, no-store, max-age=0' };

/** GET /api/dashboard/access: o acesso de quem está com o painel aberto, conferido agora no banco. */
export async function GET() {
  try {
    const session = await requireTenantMember();
    return Response.json(
      { tenantId: session.tenantId, scope: tenantAccessScope(session.userId, session) },
      { headers: PRIVATE_HEADERS },
    );
  } catch (error) {
    const response = errorToResponse(error);
    response.headers.set('Cache-Control', PRIVATE_HEADERS['Cache-Control']);
    return response;
  }
}
