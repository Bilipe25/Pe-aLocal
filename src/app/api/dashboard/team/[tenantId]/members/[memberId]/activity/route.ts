import { errorToResponse } from '@/server/errors';
import { getTeamMemberActivity } from '@/server/services/team.service';

/**
 * Atividade recente de uma pessoa da equipe. Fica fora das Server Actions porque
 * elas rodam uma de cada vez: "Salvar" esperaria esta leitura terminar.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ tenantId: string; memberId: string }> },
) {
  try {
    const { tenantId, memberId } = await params;
    return Response.json(await getTeamMemberActivity(tenantId, memberId), {
      headers: { 'Cache-Control': 'private, no-store, max-age=0' },
    });
  } catch (error) {
    return errorToResponse(error);
  }
}
