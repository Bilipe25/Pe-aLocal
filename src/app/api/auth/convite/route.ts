import { errorToResponse } from '@/server/errors';
import { validateCurrentSession } from '@/server/services/auth.service';
import { releaseMerchantPushDevice } from '@/server/services/store-staff-push-subscription.service';
import { acceptTeamInvite, previewTeamInvite } from '@/server/services/team-invite.service';
import { PRIVATE_HEADERS, readTeamAccessRequest } from '@/server/team-access-request';

/** POST /api/auth/convite: mostra de quem é o link, sem gastá-lo. */
export async function POST(request: Request) {
  try {
    const { body } = await readTeamAccessRequest(request);
    const [{ userId, ...invite }, session] = await Promise.all([
      previewTeamInvite(body),
      validateCurrentSession(),
    ]);
    return Response.json(
      { ...invite, signedInAs: session && session.userId !== userId ? session.name : null },
      { headers: PRIVATE_HEADERS },
    );
  } catch (error) {
    return errorToResponse(error);
  }
}

/** PUT /api/auth/convite: usa o link, cria o PIN e entra. */
export async function PUT(request: Request) {
  try {
    const { body, meta } = await readTeamAccessRequest(request);
    await acceptTeamInvite(body, meta);
    // O aparelho mudou de mãos: os avisos de quem o usava antes param de chegar nele.
    await releaseMerchantPushDevice();
    return Response.json({ destination: '/dashboard' }, { headers: PRIVATE_HEADERS });
  } catch (error) {
    return errorToResponse(error);
  }
}
