import { z } from 'zod';

import { privateStoreChannel, privateTeamAccessChannel } from '@/lib/pusher/channels';
import { authorizePusherChannel, isPusherServerConfigured } from '@/lib/pusher/server';
import { requireTenantMember } from '@/server/auth';
import { errorToResponse, TenantAccessError, ValidationError } from '@/server/errors';
import { Permission } from '@/server/permissions';
import { requireActiveStoreContext } from '@/server/services/store-context.service';

const authorizationSchema = z.object({
  socketId: z
    .string()
    .regex(/^\d+\.\d+$/)
    .max(100),
  channelName: z.string().max(200),
});

export async function POST(request: Request) {
  try {
    const formData = await request.formData();
    const parsed = authorizationSchema.safeParse({
      socketId: formData.get('socket_id'),
      channelName: formData.get('channel_name'),
    });
    if (!parsed.success) throw new ValidationError('A autorização do canal é inválida.');

    const { channelName } = parsed.data;
    if (channelName.startsWith('private-team-access-')) {
      // Cada pessoa só escuta o próprio canal, tenha ou não permissão de ver pedidos.
      const session = await requireTenantMember();
      if (channelName !== privateTeamAccessChannel(session.tenantId, session.userId)) {
        throw new TenantAccessError('Este canal pertence a outra pessoa.');
      }
    } else {
      // O garçom escuta o mesmo canal: os avisos só trazem ids, e os dados passam pela rota dele.
      const { tenantRole } = await requireTenantMember();
      const { store } = await requireActiveStoreContext(
        tenantRole === 'WAITER' ? Permission.SERVE_TABLES : Permission.OPERATE_KITCHEN,
      );
      if (channelName !== privateStoreChannel(store.id)) {
        throw new TenantAccessError('Este canal de pedidos não pertence à loja ativa.');
      }
    }
    if (!isPusherServerConfigured()) {
      return Response.json(
        { error: 'Tempo real indisponível.' },
        { status: 503, headers: { 'Cache-Control': 'private, no-store' } },
      );
    }

    return Response.json(authorizePusherChannel(parsed.data.socketId, parsed.data.channelName), {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch (error) {
    return errorToResponse(error);
  }
}
