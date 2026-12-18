import { aiRequestContext, boundedBody } from '@/server/services/ai-request';
import { NextResponse } from 'next/server';

import { buildVoicePrompt, VOICE_MAX_BYTES, VOICE_MIN_BYTES } from '@/domain/ai/voice';
import { getDb } from '@/server/database/client';
import { AuthorizationError, errorToResponse, ValidationError } from '@/server/errors';
import { Permission } from '@/server/permissions';
import { checkAiRate, transcribeVoice } from '@/server/services/ai-assistant.service';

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
    if (type !== 'audio/wav') throw new ValidationError('Envie um áudio.');
    const declared = Number(request.headers.get('content-length') ?? 0);
    if (declared > VOICE_MAX_BYTES)
      throw new ValidationError('Áudio longo demais: fale até 30 segundos.');

    const { session, store } = await aiRequestContext(request, Permission.VIEW_BASIC_REPORTS);
    await checkAiRate(session.userId);
    const audio = new Uint8Array(await (await boundedBody(request, VOICE_MAX_BYTES)).arrayBuffer());
    if (audio.byteLength > VOICE_MAX_BYTES) {
      throw new ValidationError('Áudio longo demais: fale até 30 segundos.');
    }
    if (audio.byteLength < VOICE_MIN_BYTES) {
      throw new ValidationError('Não deu para ouvir. Fale um pouco mais antes de parar.');
    }

    const view = new DataView(audio.buffer);
    if (
      new TextDecoder().decode(audio.slice(0, 4)) !== 'RIFF' ||
      new TextDecoder().decode(audio.slice(8, 16)) !== 'WAVEfmt ' ||
      view.getUint32(16, true) !== 16 ||
      view.getUint16(20, true) !== 1 ||
      view.getUint16(22, true) !== 1 ||
      view.getUint32(24, true) !== 16000 ||
      view.getUint16(34, true) !== 16 ||
      new TextDecoder().decode(audio.slice(36, 40)) !== 'data' ||
      view.getUint32(40, true) !== audio.length - 44 ||
      audio.length > 960044
    )
      throw new ValidationError('Gravação inválida.');
    // Nomes dos produtos ajudam o reconhecimento ("X-Bacon", "açaí 500 ml").
    const products = await getDb().product.findMany({
      where: { tenantId: session.tenantId, storeId: store.id, archivedAt: null },
      select: { name: true },
      orderBy: { updatedAt: 'desc' },
      take: 25,
    });
    const text = await transcribeVoice(
      {
        rateChecked: true,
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
