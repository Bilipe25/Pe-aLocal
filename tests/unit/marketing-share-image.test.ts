import { afterEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_SITE_OFFER } from '@/domain/billing/site-offer';

vi.mock('@/server/queries/site-offer', () => ({
  getSiteOffer: async () => DEFAULT_SITE_OFFER,
}));

import { generateMetadata as homeMetadata } from '@/app/(public)/page';
import {
  generateMetadata as segmentMetadata,
  generateStaticParams,
} from '@/app/(public)/para/[segmento]/page';

const SITE = 'https://site.exemplo.com';

describe('imagem de compartilhamento do site de vendas', () => {
  afterEach(() => vi.unstubAllEnvs());

  // Sem metadataBase, o Next completa a imagem relativa com http://localhost:3000.
  it('a página inicial usa o endereço do site como base', async () => {
    vi.stubEnv('APP_URL', SITE);
    expect((await homeMetadata()).metadataBase?.toString()).toBe(`${SITE}/`);
  });

  it.each(generateStaticParams())('/para/$segmento usa o endereço do site', async (params) => {
    vi.stubEnv('APP_URL', SITE);
    const metadata = await segmentMetadata({ params: Promise.resolve(params) });

    expect(metadata.metadataBase?.toString()).toBe(`${SITE}/`);
    expect(metadata.alternates?.canonical).toBe(`${SITE}/para/${params.segmento}`);
  });
});
