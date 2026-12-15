import 'server-only';

const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

/** Ligado só quando a chave secreta está configurada (TURNSTILE_SECRET_KEY). */
export function isTurnstileEnabled() {
  return Boolean(process.env.TURNSTILE_SECRET_KEY?.trim());
}

/**
 * Confere o token do widget com a Cloudflare. Sem chave configurada, não
 * bloqueia nada (os limites por número e por IP continuam valendo).
 */
export async function verifyTurnstileToken(input: {
  token: string | null | undefined;
  remoteIp?: string | null;
  expectedAction?: string;
}): Promise<boolean> {
  const secret = process.env.TURNSTILE_SECRET_KEY?.trim();
  if (!secret) return true;
  if (!input.token || input.token.length > 2048) return false;
  const body = new FormData();
  body.set('secret', secret);
  body.set('response', input.token);
  if (input.remoteIp) body.set('remoteip', input.remoteIp);
  try {
    const response = await fetch(SITEVERIFY_URL, {
      method: 'POST',
      body,
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) return false;
    const result = (await response.json()) as { success?: boolean; action?: string };
    if (result.success !== true) return false;
    return !input.expectedAction || result.action === input.expectedAction;
  } catch {
    return false;
  }
}
