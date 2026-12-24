/**
 * Lista única de endereços que não podem virar slug de loja.
 *
 * Uma loja com um destes slugs ficaria inacessível ou capturaria uma rota da
 * plataforma (`/offline`, `/auth`, `/api`…). Os testes garantem que toda rota
 * de primeiro nível em `src/app` e todo arquivo de primeiro nível em `public/`
 * estejam aqui.
 */
export const RESERVED_SLUGS: ReadonlySet<string> = new Set([
  // Rotas de primeiro nível da aplicação
  'admin',
  'api',
  'auth',
  'dashboard',
  'login',
  'convite',
  'logout',
  'q',
  'offline',
  'access-denied',
  'access-pending',
  'access-help',
  'forgot-password',
  'reset-password',
  // Arquivos e pastas servidos na raiz
  '_next',
  'pwa',
  'sw.js',
  'favicon.ico',
  'robots.txt',
  'sitemap.xml',
  'manifest.webmanifest',
  'offline.html',
  'public',
  'static',
  'assets',
  'images',
  'marketing',
  'uploads',
  // Reservados para páginas institucionais e futuras rotas
  'about',
  'account',
  'app',
  'blog',
  'cadastro',
  'cart',
  'comecar',
  'para',
  'checkout',
  'configuracoes',
  'conta',
  'docs',
  'entrar',
  'health',
  'help',
  'order',
  'orders',
  'payment',
  'payments',
  'pedido',
  'pedidos',
  'pricing',
  'privacy',
  'profile',
  'register',
  'settings',
  'signin',
  'signup',
  'suporte',
  'support',
  'terms',
  'webhook',
  'webhooks',
]);

export function isReservedSlug(slug: string): boolean {
  return RESERVED_SLUGS.has(slug.trim().toLowerCase());
}
