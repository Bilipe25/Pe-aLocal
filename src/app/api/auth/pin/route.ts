import { PlatformRole } from '@/server/permissions';
import { errorToResponse } from '@/server/errors';
import {
  resolvePostLoginDestination,
  validateCurrentSession,
} from '@/server/services/auth.service';
import { releaseMerchantPushDevice } from '@/server/services/store-staff-push-subscription.service';
import { signInWithPin } from '@/server/services/team-pin.service';
import { PRIVATE_HEADERS, readTeamAccessRequest } from '@/server/team-access-request';

/** POST /api/auth/pin: entra com o PIN no aparelho liberado. */
export async function POST(request: Request) {
  try {
    const { body, meta } = await readTeamAccessRequest(request);
    const { pin, redirect } = (body ?? {}) as { pin?: unknown; redirect?: unknown };
    const previousSession = await validateCurrentSession();
    const member = await signInWithPin({ pin }, meta);
    if (previousSession && previousSession.userId !== member.userId) {
      await releaseMerchantPushDevice(previousSession.userId);
    }
    return Response.json(
      {
        destination: resolvePostLoginDestination(
          { platformRole: PlatformRole.USER, tenantId: member.tenantId },
          typeof redirect === 'string' ? redirect : null,
        ),
      },
      { headers: PRIVATE_HEADERS },
    );
  } catch (error) {
    return errorToResponse(error);
  }
}
