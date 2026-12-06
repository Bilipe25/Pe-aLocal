import { requireActiveStoreContext } from '@/server/services/store-context.service';
import { Permission } from '@/server/permissions';
import { uploadOfferImageForActiveStore } from '@/server/services/store-asset.service';
import { errorToResponse, ValidationError } from '@/server/errors';
export async function POST(request: Request) {
  try {
    await requireActiveStoreContext(Permission.MANAGE_OFFERS);
    const max = 4 * 1024 * 1024;
    if (Number(request.headers.get('content-length') ?? 0) > max)
      throw new ValidationError('A imagem deve ter no máximo 3 MB.');
    // Enforce actual streamed length even if Content-Length is absent or misleading.
    const reader = request.body?.getReader();
    if (!reader) throw new ValidationError('Envie uma imagem.');
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    let size = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > max) {
          await reader.cancel();
          throw new ValidationError('O upload excede o limite permitido.');
        }
        chunks.push(new Uint8Array(value));
      }
    } finally {
      reader.releaseLock();
    }
    const form = await new Response(new Blob(chunks), {
      headers: { 'Content-Type': request.headers.get('content-type') ?? '' },
    }).formData();
    const file = form.get('file');
    if (!(file instanceof File)) throw new ValidationError('Selecione uma imagem.');
    const asset = await uploadOfferImageForActiveStore(file, String(form.get('altText') ?? ''));
    return Response.json(
      { asset },
      { status: 201, headers: { 'Cache-Control': 'private, no-store' } },
    );
  } catch (error) {
    return errorToResponse(error);
  }
}
