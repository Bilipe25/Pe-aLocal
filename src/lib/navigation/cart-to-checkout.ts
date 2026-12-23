/** Mais que isso, a página chegou por outro caminho e entra sem animação. */
const MARK_MAX_AGE_MS = 8_000;

let forget: (() => void) | undefined;

/** O cliente tocou em continuar e a página está trocando. */
export function isLeavingCart() {
  return forget !== undefined;
}

/**
 * Marca que o finalizar vem da sacola: só nesse caminho o conteúdo entra deslizando
 * (`data-from-cart` em storefront.css). Recarregar, abrir por link ou voltar do pedido
 * mostra a tela pronta. A marca sai na primeira entrada, para o formulário não repetir
 * a animação quando toma o lugar do esqueleto.
 */
export function markLeavingCart() {
  forget?.();
  const theme = document.querySelector('.storefront-theme');
  if (!theme) return;
  const onAnimationEnd = (event: Event) => {
    if ((event as AnimationEvent).animationName === 'storefront-checkout-in') forget?.();
  };
  const timer = window.setTimeout(() => forget?.(), MARK_MAX_AGE_MS);
  forget = () => {
    window.clearTimeout(timer);
    theme.removeEventListener('animationend', onAnimationEnd);
    theme.removeAttribute('data-from-cart');
    forget = undefined;
  };
  theme.addEventListener('animationend', onAnimationEnd);
  theme.setAttribute('data-from-cart', '');
}
