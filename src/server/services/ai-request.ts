import 'server-only';
import { ValidationError } from '@/server/errors';
import { requireTenantStoreAccess } from '@/server/auth';

import type { Permission } from '@/server/permissions';
import { z } from 'zod';
export async function aiRequestContext(request: Request, permission: Permission) {
  const id = z.uuid().safeParse(request.headers.get('x-store-id'));
  if (!id.success) throw new ValidationError('Selecione a loja novamente.');
  return requireTenantStoreAccess(id.data, permission);
}
export async function boundedBody(request: Request, max: number) {
  const reader = request.body?.getReader();
  if (!reader) throw new ValidationError('Conteúdo vazio.');
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel();
      throw new ValidationError('Conteúdo grande demais.');
    }
    chunks.push(new Uint8Array(value));
  }
  return new Response(new Blob(chunks), {
    headers: { 'content-type': request.headers.get('content-type') ?? '' },
  });
}
