/** Parâmetro da URL que mantém a sacola aberta por cima do cardápio. */
export const CART_WINDOW_PARAM = 'sacola';

/** Endereço da sacola: a janela no cardápio ou a página de sempre. */
export function storefrontCartHref(storeSlug: string, cartWindow: boolean) {
  return cartWindow ? `/${storeSlug}?${CART_WINDOW_PARAM}=1` : `/${storeSlug}/cart`;
}
