const INTERNAL_ORIGIN = 'https://pedidolocal.internal';

/**
 * Devolve o caminho só quando ele fica dentro do próprio site; senão, `null`.
 * Navegadores tratam `\` como `/`, e `/.//site` vira `//site` depois de
 * normalizado: os dois levariam a pessoa para outro site.
 */
export function safeInternalPath(value?: string | null): string | null {
  if (!value || value.length > 2048 || !value.startsWith('/')) return null;
  if (/[\\\u0000-\u001f\u007f]/.test(value)) return null;

  try {
    const parsed = new URL(value, INTERNAL_ORIGIN);
    if (parsed.origin !== INTERNAL_ORIGIN || parsed.pathname.startsWith('//')) return null;
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return null;
  }
}
