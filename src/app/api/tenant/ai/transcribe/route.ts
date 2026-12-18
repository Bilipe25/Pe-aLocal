import { NextResponse } from 'next/server';

import { buildVoicePrompt, VOICE_MAX_BYTES, VOICE_MIN_BYTES } from '@/domain/ai/voice';
import { getDb } from '@/server/database/client';
import { AuthorizationError, errorToResponse, ValidationError } from '@/server/errors';
import { Permission } from '@/server/permissions';
import { transcribeVoice } from '@/server/services/ai-assistant.service';
import { requireActiveStoreContext } from '@/server/services/store-context.service';

/**
 * Ditado do assistente: recebe o áudio cru (corpo da requisição, até ~30 s) e
 * devolve `{ text }`. O áudio não é guardado.
 */
export async function POST(request: Request) {
  try {
    // Só o próprio painel chama esta rota (proteção contra outro site postar).
    const origin = request.headers.get('origin');
    if (!origin || new URL(origin).host !== new URL(request.url).host) {
      throw new AuthorizationError('Origem não permitida.');
    }
    const type = request.headers.get('content-type') ?? '';
    if (!type.startsWith('audio/')) throw new ValidationError('Envie um áudio.');
    const declared = Number(request.headers.get('content-length') ?? 0);
    if (declared > VOICE_MAX_BYTES)
      throw new ValidationError('Áudio longo demais: fale até 30 segundos.');

    const { session, store } = await requireActiveStoreContext(Permission.VIEW_BASIC_REPORTS);
    const audio = new Uint8Array(await request.arrayBuffer());
    if (audio.byteLength > VOICE_MAX_BYTES) {
      throw new ValidationError('Áudio longo demais: fale até 30 segundos.');
    }
    if (audio.byteLength < VOICE_MIN_BYTES) {
      throw new ValidationError('Não deu para ouvir. Fale um pouco mais antes de parar.');
    }

    // Nomes dos produtos ajudam o reconhecimento ("X-Bacon", "açaí 500 ml").
    const products = await getDb().product.findMany({
      where: { tenantId: session.tenantId, storeId: store.id, archivedAt: null },
      select: { name: true },
      orderBy: { updatedAt: 'desc' },
      take: 25,
    });
    const text = await transcribeVoice(
      {
        tenantId: session.tenantId,
        storeId: store.id,
        userId: session.userId,
        timeZone: store.timeZone,
        entitlement: store.entitlement,
      },
      audio,
      buildVoicePrompt(products.map((product) => product.name)),
    );
    return NextResponse.json({ text }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return errorToResponse(error);
  }
}
