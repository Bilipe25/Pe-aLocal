/**
 * Nome e arquivos da marca do sistema, só para o lado do lojista.
 * O cardápio do cliente não pode usar nada daqui (ver merchant-brand.test.ts).
 */
export const MERCHANT_BRAND_NAME = 'Pratoca';

// `/pwa/*` fica um ano em cache: para trocar uma imagem, publique com outro nome.
const BASE = '/pwa/pratoca';

export const MERCHANT_LOGOS = {
  logo: { light: `${BASE}/logo-colorido-v1.svg`, dark: `${BASE}/logo-fundo-escuro-v1.svg` },
  symbol: {
    light: `${BASE}/simbolo-colorido-v1.svg`,
    dark: `${BASE}/simbolo-fundo-escuro-v1.svg`,
  },
} as const;

export const MERCHANT_ICONS = {
  favicon: `${BASE}/favicon-v1.svg`,
  favicon32: `${BASE}/favicon-32-v1.png`,
  any192: `${BASE}/icone-192-v1.png`,
  any512: `${BASE}/icone-512-v1.png`,
  maskable512: `${BASE}/icone-maskable-512-v1.png`,
  apple180: `${BASE}/apple-touch-icon-180-v1.png`,
} as const;

/** Ícones da aba e do iPhone, no formato dos metadados do Next. */
export const MERCHANT_METADATA_ICONS = {
  icon: [
    { url: MERCHANT_ICONS.favicon32, sizes: '32x32', type: 'image/png' },
    { url: MERCHANT_ICONS.any192, sizes: '192x192', type: 'image/png' },
    { url: MERCHANT_ICONS.favicon, sizes: 'any', type: 'image/svg+xml' },
  ],
  apple: [{ url: MERCHANT_ICONS.apple180, sizes: '180x180', type: 'image/png' }],
};
