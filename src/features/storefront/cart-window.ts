/** Parâmetro da URL que mantém a sacola aberta por cima do cardápio. */
export const CART_WINDOW_PARAM = 'sacola';

/** Endereço da sacola: a janela por cima do cardápio. */
export function storefrontCartHref(storeSlug: string) {
  return `/${storeSlug}?${CART_WINDOW_PARAM}=1`;
}
