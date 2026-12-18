/**
 * Avisos de "Adicionado à sacola" no celular aparecem embaixo, logo acima da
 * navegação: no topo eles cobriam o menu de categorias. Sem a navegação visível
 * (computador, mesa por QR), vale a posição padrão do Toaster.
 */
export function storefrontToastPosition(): 'bottom-center' | undefined {
  if (typeof document === 'undefined') return undefined;
  const nav = document.querySelector('.storefront-bottom-nav');
  return nav && nav.getClientRects().length > 0 ? 'bottom-center' : undefined;
}
