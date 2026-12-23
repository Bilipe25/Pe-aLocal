import 'server-only';

import { getStorefrontNewLookStyle } from '@/features/customization/new-look';
import { getStorefrontThemeStyle } from '@/features/customization/theme';
import type { StoreCustomizationConfig } from '@/schemas/customization';

/** Lista de slugs separados por vírgula; `*` vale para todas as lojas. */
function isListed(list: string | undefined, storeSlug: string) {
  const slugs = (list ?? '')
    .split(',')
    .map((slug) => slug.trim().toLowerCase())
    .filter(Boolean);

  return slugs.includes('*') || slugs.includes(storeSlug.toLowerCase());
}

/**
 * Lojas que já usam o visual novo da vitrine (STOREFRONT_NEW_LOOK_SLUGS). Vazia ou
 * ausente mantém o visual atual, então publicar o código não muda nenhuma loja.
 */
export function isStorefrontNewLookEnabled(storeSlug: string): boolean {
  return isListed(process.env.STOREFRONT_NEW_LOOK_SLUGS, storeSlug);
}

/**
 * Lojas em que o cliente escolhe entrega, retirada e bairro já na sacola
 * (STOREFRONT_CART_FULFILLMENT_SLUGS). Chave separada porque mexe em taxa e total:
 * dá para desligar sem perder o visual novo. Sem o visual novo ela não faz nada.
 */
export function isStorefrontCartFulfillmentEnabled(storeSlug: string): boolean {
  return (
    isStorefrontNewLookEnabled(storeSlug) &&
    isListed(process.env.STOREFRONT_CART_FULFILLMENT_SLUGS, storeSlug)
  );
}

/**
 * Lojas com o checkout em uma página (STOREFRONT_ONE_PAGE_CHECKOUT_SLUGS). Precisa da
 * escolha de entrega na sacola. Desligada, a loja volta para as quatro etapas.
 */
export function isStorefrontOnePageCheckoutEnabled(storeSlug: string): boolean {
  return (
    isStorefrontCartFulfillmentEnabled(storeSlug) &&
    isListed(process.env.STOREFRONT_ONE_PAGE_CHECKOUT_SLUGS, storeSlug)
  );
}

/**
 * Lojas em que a sacola abre como janela por cima do cardápio
 * (STOREFRONT_CART_WINDOW_SLUGS). Precisa da escolha de entrega na sacola. Desligada,
 * a sacola volta a ser só a página `/cart`, que continua existindo de qualquer jeito.
 */
export function isStorefrontCartWindowEnabled(storeSlug: string): boolean {
  return (
    isStorefrontCartFulfillmentEnabled(storeSlug) &&
    isListed(process.env.STOREFRONT_CART_WINDOW_SLUGS, storeSlug)
  );
}

/** Cores e fontes da loja no visual que ela usa hoje. */
export function getStorefrontStyle(storeSlug: string, config: StoreCustomizationConfig) {
  return isStorefrontNewLookEnabled(storeSlug)
    ? getStorefrontNewLookStyle(config)
    : getStorefrontThemeStyle(config);
}
