import { it, expect, vi, afterEach } from 'vitest';
import { previewMenuEnabled } from '@/server/banners/rollout';
import { updateMenuBanner } from '@/features/banners/actions';
import { updateTag, revalidatePath } from 'next/cache';
vi.mock('next/cache', () => ({ updateTag: vi.fn(), revalidatePath: vi.fn() }));
vi.mock('@/server/services/menu-banner.service', () => ({
  changeMenuBanner: async () => ({ id: 'b', slug: 'loja-teste' }),
}));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});
it.each([
  ['staging', 'true', 'true', true],
  ['production', 'true', 'true', false],
  ['development', 'true', 'true', false],
  [undefined, 'true', 'true', false],
  ['staging', 'false', 'true', false],
  ['staging', 'true', 'false', false],
] as const)('build implantado %s, esquema %s, prévia %s', (env, schema, preview, expected) => {
  vi.stubEnv('NODE_ENV', 'production');
  vi.stubEnv('APP_ENV', env);
  vi.stubEnv('MENU_BANNERS_SCHEMA_READY', schema);
  vi.stubEnv('MENU_BANNERS_PREVIEW', preview);
  expect(previewMenuEnabled()).toBe(expected);
});
it('uma alteração invalida o cardápio, Loja e painel da loja autorizada', async () => {
  await updateMenuBanner('s', { action: 'DISABLE', current: { id: 'b', version: 0 } });
  expect(updateTag).toHaveBeenCalledWith('banners:s');
  expect(updateTag).toHaveBeenCalledWith('store-slug:loja-teste');
  for (const path of ['/loja-teste', '/loja-teste/mais', '/dashboard/offers'])
    expect(revalidatePath).toHaveBeenCalledWith(path);
});
