// Prepara a foto no navegador antes do envio: reduz o lado maior e comprime,
// para que fotos de celular (5–15 MB) caibam no limite do servidor.

export const IMAGE_UPLOAD_LIMIT_BYTES = 3 * 1024 * 1024;
/** Maior arquivo que o lojista pode escolher; ele é comprimido antes de subir. */
export const IMAGE_PICK_LIMIT_BYTES = 25 * 1024 * 1024;
export const IMAGE_ACCEPT = 'image/png,image/jpeg,image/webp,image/avif';
const ACCEPTED = IMAGE_ACCEPT.split(',');

export class ImagePrepareError extends Error {}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number) {
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
}

/**
 * Devolve um arquivo pronto para envio. Imagens pequenas passam intactas; as
 * grandes viram WebP (ou JPEG, se o navegador não gerar WebP) com até `maxSide` px.
 */
export async function prepareImageForUpload(
  file: File,
  {
    maxSide = 1600,
    maxBytes = IMAGE_UPLOAD_LIMIT_BYTES,
  }: { maxSide?: number; maxBytes?: number } = {},
): Promise<File> {
  const limitLabel = `${Math.round(maxBytes / (1024 * 1024))} MB`;
  if (!ACCEPTED.includes(file.type)) {
    throw new ImagePrepareError('Use uma foto PNG, JPEG, WebP ou AVIF.');
  }
  if (file.size > IMAGE_PICK_LIMIT_BYTES) {
    throw new ImagePrepareError('A foto passou de 25 MB. Escolha uma imagem menor.');
  }
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') {
    if (file.size <= maxBytes) return file;
    throw new ImagePrepareError(`A foto deve ter no máximo ${limitLabel}.`);
  }

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    if (file.size <= maxBytes) return file;
    throw new ImagePrepareError('Não foi possível ler esta foto. Tente outra imagem.');
  }

  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  if (scale === 1 && file.size <= 600 * 1024) {
    bitmap.close();
    return file;
  }
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext('2d');
  if (!context) {
    bitmap.close();
    if (file.size <= maxBytes) return file;
    throw new ImagePrepareError('Não foi possível preparar a foto.');
  }
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();

  for (const [type, quality] of [
    ['image/webp', 0.85],
    ['image/jpeg', 0.85],
    ['image/jpeg', 0.7],
  ] as const) {
    const blob = await canvasToBlob(canvas, type, quality);
    if (blob && blob.type === type && blob.size <= maxBytes) {
      if (blob.size >= file.size && file.size <= maxBytes) return file;
      const base = file.name.replace(/\.[^.]+$/, '') || 'foto';
      return new File([blob], `${base}.${type === 'image/webp' ? 'webp' : 'jpg'}`, { type });
    }
  }
  if (file.size <= maxBytes) return file;
  throw new ImagePrepareError(`Não foi possível reduzir a foto para ${limitLabel}.`);
}

/** Envia a foto já preparada para o servidor e devolve o asset criado. */
export async function uploadTenantImage(
  file: File,
  target: { productId?: string; optionId?: string; categoryId?: string },
  altText: string,
): Promise<{ id: string; url?: string }> {
  const prepared = await prepareImageForUpload(file, {
    maxBytes: target.categoryId ? 2 * 1024 * 1024 : IMAGE_UPLOAD_LIMIT_BYTES,
    maxSide: target.optionId || target.categoryId ? 800 : 1600,
  });
  const payload = new FormData();
  payload.set('file', prepared);
  for (const [key, value] of Object.entries(target)) if (value) payload.set(key, value);
  payload.set('altText', altText.slice(0, 160));
  const response = await fetch('/api/tenant/assets', { method: 'POST', body: payload });
  const text = await response.text();
  let body: { asset?: { id: string; url?: string }; message?: string } = {};
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(`O servidor não concluiu o envio (HTTP ${response.status}).`);
  }
  if (!response.ok || !body.asset) {
    throw new Error(body.message ?? 'Não foi possível enviar a foto.');
  }
  return body.asset;
}
