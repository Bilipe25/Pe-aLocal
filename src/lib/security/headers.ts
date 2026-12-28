/**
 * Cabeçalhos de segurança aplicados pelo middleware a todas as páginas.
 *
 * CSP sem nonce de propósito: nonce exige renderização dinâmica e quebraria o
 * cardápio em cache (ISR). Por isso scripts inline do Next continuam liberados
 * com 'unsafe-inline', mas a política ainda bloqueia scripts, frames e
 * conexões de outros domínios, plugins e uso da página dentro de iframes.
 */

import { isStaffSessionPath } from '@/lib/supabase/session-scope';

const MERCADO_PAGO_AUTH_ORIGIN = 'https://auth.mercadopago.com';
// SDK MercadoPago.js V2 (gera o Device ID), usado só no checkout com Pix automático.
const MERCADO_PAGO_SECURITY_SCRIPT_ORIGINS = [
  'https://sdk.mercadopago.com',
  'https://www.mercadopago.com',
  'https://http2.mlstatic.com',
];
const MERCADO_PAGO_SECURITY_CONNECT_ORIGINS = [
  'https://*.mercadopago.com',
  'https://*.mercadolibre.com',
  'https://*.mercadolivre.com',
];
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
      ...MERCADO_PAGO_SECURITY_SCRIPT_ORIGINS,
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
      ...MERCADO_PAGO_SECURITY_CONNECT_ORIGINS,
      ...(isDevelopment ? ['ws:', 'http://localhost:*'] : []),
    ],
    'worker-src': ["'self'", 'blob:'],
    'manifest-src': ["'self'"],
    'frame-src': [...(turnstileEnabled() ? [TURNSTILE_ORIGIN] : []), 'https://*.mercadopago.com'],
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

/**
 * Páginas de onde a equipe chega ao painel sem recarregar o navegador. A permissão
 * vale para o documento em que a pessoa entrou: liberar só `/dashboard` deixaria
 * localização e microfone bloqueados logo depois do login.
 */
const STAFF_ENTRY_PREFIXES = ['/comecar', '/para'];

/**
 * Localização (taxa por distância) e microfone (ditado do assistente) só para o próprio
 * site e só no caminho da equipe. O cardápio público continua sem acesso a nada.
 */
export function buildPermissionsPolicy({
  pathname,
  isStorefrontDomain,
}: {
  pathname: string;
  /** Domínio próprio da loja: ali `/` é o cardápio, não o site de vendas. */
  isStorefrontDomain: boolean;
}) {
  const isStaffPage =
    !isStorefrontDomain &&
    (pathname === '/' ||
      isStaffSessionPath(pathname) ||
      STAFF_ENTRY_PREFIXES.some(
        (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
      ));
  const allowed = isStaffPage ? '(self)' : '()';
  return `camera=(), microphone=${allowed}, geolocation=${allowed}`;
}

export function isHttpsRequest(request: { nextUrl: URL; headers: Headers }) {
  const forwardedProto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim();
  return (forwardedProto ?? request.nextUrl.protocol.replace(':', '')) === 'https';
}
