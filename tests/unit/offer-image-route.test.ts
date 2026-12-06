// @vitest-environment node
import { beforeEach, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ context: vi.fn(), upload: vi.fn() }));
vi.mock('@/server/services/store-context.service', () => ({
  requireActiveStoreContext: mocks.context,
}));
vi.mock('@/server/services/store-asset.service', () => ({
  uploadOfferImageForActiveStore: mocks.upload,
}));
import { POST } from '@/app/api/tenant/offers/image/route';
import { Permission } from '@/server/permissions';
import { AuthorizationError } from '@/server/errors';
beforeEach(() => {
  vi.clearAllMocks();
  mocks.context.mockResolvedValue({});
  mocks.upload.mockResolvedValue({ id: 'asset' });
});
it('exige permissão de ofertas antes de ler o upload', async () => {
  mocks.context.mockRejectedValue(new AuthorizationError('Sem permissão.'));
  const result = await POST(
    new Request('http://localhost/api/tenant/offers/image', { method: 'POST', body: 'invalid' }),
  );
  expect(result.status).toBe(403);
  expect(mocks.context).toHaveBeenCalledWith(Permission.MANAGE_OFFERS);
  expect(mocks.upload).not.toHaveBeenCalled();
});
it('limita o corpo real mesmo quando o tamanho declarado é falso', async () => {
  const result = await POST(
    new Request('http://localhost/api/tenant/offers/image', {
      method: 'POST',
      body: new Uint8Array(4 * 1024 * 1024 + 1),
      headers: { 'content-length': '1' },
    }),
  );
  expect(result.status).toBe(400);
  expect(mocks.upload).not.toHaveBeenCalled();
});
it('envia a imagem para o serviço autorizado e não permite cache da resposta', async () => {
  const body = new FormData();
  body.set('file', new File(['image'], 'image.png', { type: 'image/png' }));
  const result = await POST(
    new Request('http://localhost/api/tenant/offers/image', { method: 'POST', body }),
  );
  expect(result.status).toBe(201);
  expect(result.headers.get('cache-control')).toContain('no-store');
  expect(mocks.upload).toHaveBeenCalledOnce();
});
