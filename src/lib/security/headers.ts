/**
 * Cabeçalhos de segurança aplicados pelo middleware a todas as páginas.
 *
 * CSP sem nonce de propósito: nonce exige renderização dinâmica e quebraria o
 * cardápio em cache (ISR). Por isso scripts inline do Next continuam liberados
 * com 'unsafe-inline', mas a política ainda bloqueia scripts, frames e
 * conexões de outros domínios, plugins e uso da página dentro de iframes.
 */

const MERCADO_PAGO_AUTH_ORIGIN = 'https://auth.mercadopago.com';
// Cloudflare Turnstile (anti-robô no envio de código), só com a chave pública no build.
const TURNSTILE_ORIGIN = 'https://challenges.cloudflare.com';
const turnstileEnabled = () => Boolean(process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim());

export function buildContentSecurityPolicy({ isDevelopment }: { isDevelopment: boolean }) {
  const directives: Record<string, string[]> = {
    'default-src': ["'self'"],
    'script-src': [
      "'self'",
      "'unsafe-inline'",
      ...(isDevelopment ? ["'unsafe-eval'"] : []),
      ...(turnstileEnabled() ? [TURNSTILE_ORIGIN] : []),
    ],
    'style-src': ["'self'", "'unsafe-inline'"],
    // Fotos legadas de produto podem vir de qualquer endereço https.
    'img-src': ["'self'", 'data:', 'blob:', 'https:'],
    'font-src': ["'self'", 'data:'],
    'connect-src': [
      "'self'",
      'https://*.supabase.co',
      'wss://*.supabase.co',
      'https://*.pusher.com',
      'wss://*.pusher.com',
      ...(isDevelopment ? ['ws:', 'http://localhost:*'] : []),
    ],
    'worker-src': ["'self'", 'blob:'],
    'manifest-src': ["'self'"],
    'frame-src': turnstileEnabled() ? [TURNSTILE_ORIGIN] : ["'none'"],
    'frame-ancestors': ["'none'"],
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
    // Sem JavaScript, o formulário de conexão segue o redirect para o Mercado Pago.
    'form-action': ["'self'", MERCADO_PAGO_AUTH_ORIGIN],
  };

  const policy = Object.entries(directives).map(
    ([directive, values]) => `${directive} ${values.join(' ')}`,
  );
  if (!isDevelopment) policy.push('upgrade-insecure-requests');
  return policy.join('; ');
}

/** Dois anos; sem `preload`, que é difícil de desfazer e afetaria domínios próprios das lojas. */
export const STRICT_TRANSPORT_SECURITY = 'max-age=63072000; includeSubDomains';

export function isHttpsRequest(request: { nextUrl: URL; headers: Headers }) {
  const forwardedProto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim();
  return (forwardedProto ?? request.nextUrl.protocol.replace(':', '')) === 'https';
}
