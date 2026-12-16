'use client';

/**
 * Cloudflare Turnstile no navegador. Só é usado quando
 * NEXT_PUBLIC_TURNSTILE_SITE_KEY existe no build; sem ela, devolve `null` e o
 * servidor (sem TURNSTILE_SECRET_KEY) também não exige o token.
 */
interface TurnstileApi {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string;
      action?: string;
      appearance?: 'always' | 'execute' | 'interaction-only';
      retry?: 'auto' | 'never';
      callback: (token: string) => void;
      'error-callback'?: (errorCode?: string) => boolean | void;
      'expired-callback'?: () => void;
    },
  ) => string;
  remove: (widgetId: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
let scriptPromise: Promise<TurnstileApi> | null = null;

export function turnstileSiteKey() {
  return process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim() || null;
}

function loadTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  scriptPromise ??= new Promise<TurnstileApi>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SCRIPT_URL;
    script.async = true;
    // Uma conexão interrompida pode não disparar onerror. A próxima tentativa
    // precisa de um novo script em vez de reutilizar uma promessa pendente.
    const timer = setTimeout(fail, 15_000);
    function fail() {
      clearTimeout(timer);
      script.onload = script.onerror = null;
      script.remove();
      scriptPromise = null;
      reject(new Error('turnstile'));
    }
    script.onerror = fail;
    script.onload = () => {
      if (!window.turnstile) return fail();
      clearTimeout(timer);
      resolve(window.turnstile);
    };
    document.head.appendChild(script);
  });
  return scriptPromise;
}

/**
 * Gera um token novo a cada envio. O desafio só aparece na tela quando a
 * Cloudflare desconfia do visitante (`interaction-only`).
 */
export async function getTurnstileToken(
  container: HTMLElement | null,
  action: string,
): Promise<string | null> {
  const siteKey = turnstileSiteKey();
  if (!siteKey) return null;
  if (!container) throw new Error('Não foi possível confirmar que você não é um robô.');
  const api = await loadTurnstile().catch(() => {
    throw new Error('Não foi possível carregar a verificação. Confira sua conexão.');
  });
  return new Promise<string>((resolve, reject) => {
    let widgetId = '';
    // Remover o widget dentro do próprio callback faz o Turnstile acusar
    // "Nothing to reset"; a remoção fica para depois do callback terminar.
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('A verificação anti-robô demorou demais. Tente de novo.'));
    }, 30_000);
    const cleanup = () => {
      clearTimeout(timer);
      const id = widgetId;
      widgetId = '';
      if (id) setTimeout(() => api.remove(id), 0);
    };
    try {
      widgetId = api.render(container, {
        sitekey: siteKey,
        action,
        appearance: 'interaction-only',
        retry: 'never',
        callback: (token) => {
          cleanup();
          resolve(token);
        },
        'error-callback': (errorCode) => {
          console.warn('[TURNSTILE_ERROR]', errorCode);
          cleanup();
          reject(
            new Error(
              `Não foi possível confirmar que você não é um robô${errorCode ? ` (código ${errorCode})` : ''}. Tente de novo.`,
            ),
          );
          return true;
        },
        'expired-callback': () => {
          cleanup();
          reject(new Error('A verificação expirou. Tente de novo.'));
        },
      });
    } catch (error) {
      cleanup();
      reject(error);
    }
  });
}
