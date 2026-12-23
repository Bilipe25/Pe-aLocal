import { CART_WINDOW_PARAM } from '@/features/storefront/cart-window';

/** Marca a entrada do histórico criada ao abrir a sacola por um toque no cardápio. */
const HISTORY_MARKER = 'storefrontCartWindow';
/** Ponto do cardápio em que a sacola foi aberta; sobrevive à ida ao checkout. */
const SCROLL_KEY = 'storefront-cart-window-scroll';

let mountedWindows = 0;
let closing = false;

/** Avisa que há um cardápio na tela capaz de mostrar a sacola por cima. */
export function registerCartWindow() {
  mountedWindows += 1;
  return () => {
    mountedWindows -= 1;
  };
}

function currentUrl(change: (params: URLSearchParams) => void) {
  const url = new URL(window.location.href);
  change(url.searchParams);
  return `${url.pathname}${url.search}${url.hash}`;
}

function isCartWindowUrl() {
  return new URLSearchParams(window.location.search).get(CART_WINDOW_PARAM) === '1';
}

function rememberScroll() {
  try {
    window.sessionStorage.setItem(
      SCROLL_KEY,
      JSON.stringify({ path: window.location.pathname, y: Math.round(window.scrollY) }),
    );
  } catch {
    // Sem armazenamento, o cardápio só volta para o começo.
  }
}

/**
 * Ponto da lista a recuperar quando o cardápio monta já com a sacola aberta, na volta
 * do checkout. Zero em qualquer outra chegada.
 */
export function readCartWindowScroll(): number {
  if (!isCartWindowUrl()) return 0;
  try {
    const saved: unknown = JSON.parse(window.sessionStorage.getItem(SCROLL_KEY) ?? 'null');
    if (!saved || typeof saved !== 'object') return 0;
    const { path, y } = saved as { path?: unknown; y?: unknown };
    return path === window.location.pathname && typeof y === 'number' && y > 0 ? y : 0;
  } catch {
    return 0;
  }
}

/**
 * Abre a sacola na tela atual, sem ir ao servidor. A abertura vira uma entrada no
 * histórico: o voltar do celular fecha a sacola em vez de sair do cardápio.
 * Devolve `false` fora do cardápio; ali quem chamou navega até ele.
 */
export function openCartWindow(): boolean {
  if (mountedWindows === 0) return false;
  if (!isCartWindowUrl()) {
    rememberScroll();
    window.history.pushState(
      { [HISTORY_MARKER]: true },
      '',
      currentUrl((params) => params.set(CART_WINDOW_PARAM, '1')),
    );
  }
  return true;
}

/** Fecha a sacola e deixa o cliente no cardápio, no mesmo ponto da lista. */
export function closeCartWindow() {
  // Dois toques seguidos no X não podem voltar duas telas.
  if (closing) return;
  if (window.history.state?.[HISTORY_MARKER]) {
    closing = true;
    window.addEventListener('popstate', () => (closing = false), { once: true });
    window.history.back();
    return;
  }
  // Chegou direto pelo link: não há cardápio atrás no histórico, só limpa o endereço.
  window.history.replaceState(
    null,
    '',
    currentUrl((params) => params.delete(CART_WINDOW_PARAM)),
  );
}
