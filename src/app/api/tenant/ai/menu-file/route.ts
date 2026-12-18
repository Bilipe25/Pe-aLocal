import { aiRequestContext, boundedBody } from '@/server/services/ai-request';
import {
  AI_MENU_PDF_MAX_BYTES,
  AI_MENU_PHOTO_MAX_BYTES,
  buildMenuPhotoPrompt,
  cleanMenuSourceText,
} from '@/domain/ai/catalog-assist';
import { extractPdfText } from '@/server/ai';
import { AuthorizationError, errorToResponse, ValidationError } from '@/server/errors';
import { Permission } from '@/server/permissions';

import {
  checkAiRate,
  getAiQuotaStatus,
  runAiTextTask,
} from '@/server/services/ai-assistant.service';

const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

function toBase64(bytes: Uint8Array) {
  let binary = '';
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}

/**
 * Lê o cardápio de uma foto ou PDF e devolve o texto para o lojista conferir
 * na caixa de texto. Depois, "Organizar com IA" segue o caminho do texto.
 *  - Foto: um modelo com visão copia o texto (gasta 1 pedido da cota).
 *  - PDF com texto: conversão direta, sem gastar cota.
 */
export async function POST(request: Request) {
  try {
    const origin = request.headers.get('origin');
    if (!origin || new URL(origin).host !== new URL(request.url).host) {
      throw new AuthorizationError('Origem não permitida.');
    }
    const declared = Number(request.headers.get('content-length') ?? 0);
    if (declared > AI_MENU_PDF_MAX_BYTES + 64 * 1024) {
      throw new ValidationError('Arquivo grande demais. Envie até 8 MB.');
    }

    const { session, store } = await aiRequestContext(request, Permission.MANAGE_CATALOG);
    await checkAiRate(session.userId);
    const task = {
      rateChecked: true,
      tenantId: session.tenantId,
      storeId: store.id,
      userId: session.userId,
      timeZone: store.timeZone,
      entitlement: store.entitlement,
    };

    const form = await (await boundedBody(request, AI_MENU_PDF_MAX_BYTES + 65536)).formData();
    const file = form.get('file');
    if (!(file instanceof File) || file.size === 0) {
      throw new ValidationError('Escolha uma foto ou um PDF do cardápio.');
    }
    const bytes = new Uint8Array(await file.arrayBuffer());

    const header = String.fromCharCode(...bytes.slice(0, 12));
    const detected = header.startsWith('%PDF-')
      ? 'application/pdf'
      : header.startsWith('\xff\xd8\xff')
        ? 'image/jpeg'
        : header.startsWith('\x89PNG\r\n\x1a\n')
          ? 'image/png'
          : header.startsWith('RIFF') && header.endsWith('WEBP')
            ? 'image/webp'
            : null;
    if (!detected || detected !== file.type)
      throw new ValidationError('O conteúdo não corresponde ao tipo do arquivo.');
    if (file.type === 'application/pdf') {
      if (bytes.byteLength > AI_MENU_PDF_MAX_BYTES) {
        throw new ValidationError('PDF grande demais. Envie até 8 MB.');
      }
      const raw = await extractPdfText(bytes.buffer, file.name || 'cardapio.pdf').catch(
        (error: unknown) => {
          console.error('[AI_PDF_ERROR]', error instanceof Error ? error.message : error);
          return '';
        },
      );
      if (raw === null) {
        throw new ValidationError('Leitura de PDF indisponível agora. Envie uma foto do cardápio.');
      }
      const { text, truncated } = cleanMenuSourceText(raw);
      if (text.length < 20) {
        throw new ValidationError(
          'Esse PDF não tem texto para copiar (parece uma imagem). Tire um print e envie como foto.',
        );
      }
      return Response.json(
        { text, truncated, source: 'pdf', quota: await getAiQuotaStatus(task) },
        { headers: { 'Cache-Control': 'private, no-store' } },
      );
    }

    if (!IMAGE_TYPES.has(file.type)) {
      throw new ValidationError('Envie uma foto (JPG, PNG ou WebP) ou um PDF.');
    }
    if (bytes.byteLength > AI_MENU_PHOTO_MAX_BYTES) {
      throw new ValidationError('Foto grande demais. Envie até 4 MB.');
    }
    const prompt = buildMenuPhotoPrompt();
    const result = await runAiTextTask(task, 'catalog.import-photo', {
      messages: [
        { role: 'system', content: prompt.system },
        { role: 'user', content: prompt.user },
      ],
      images: [`data:${file.type};base64,${toBase64(bytes)}`],
      maxTokens: prompt.maxTokens,
      temperature: prompt.temperature,
      timeoutMs: prompt.timeoutMs,
    });
    const { text, truncated } = cleanMenuSourceText(result.text);
    if (text.length < 20) {
      throw new ValidationError(
        'Não consegui ler o cardápio nessa foto. Tente uma foto mais nítida, de frente e com boa luz.',
      );
    }
    return Response.json(
      { text, truncated, source: 'photo', quota: result.quota },
      { headers: { 'Cache-Control': 'private, no-store' } },
    );
  } catch (error) {
    return errorToResponse(error);
  }
}
