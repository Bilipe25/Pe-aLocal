import type { TenantRole } from '@prisma/client';

/** Papéis que podem entrar só com PIN. Dono e gerente usam sempre e-mail e senha. */
export const PIN_ROLES = [
  'ATTENDANT',
  'WAITER',
  'KITCHEN',
  'COURIER',
] as const satisfies TenantRole[];

export const MAX_PIN_ATTEMPTS = 5;
export const INVITE_TTL_MS = 24 * 60 * 60 * 1000;
export const PIN_SESSION_TTL_SECONDS = 12 * 60 * 60;

export function isPinRole(role: TenantRole): boolean {
  return (PIN_ROLES as readonly TenantRole[]).includes(role);
}

// Quem entra por convite não informa e-mail, mas a conta exige um. O domínio
// `.invalid` é reservado e nunca recebe mensagem.
const PIN_ONLY_EMAIL_DOMAIN = '@equipe.invalid';

export function pinOnlyEmail(id: string) {
  return `${id}${PIN_ONLY_EMAIL_DOMAIN}`;
}

export function isPinOnlyEmail(email: string) {
  return email.endsWith(PIN_ONLY_EMAIL_DOMAIN);
}

/** Quatro números iguais ou em sequência são os primeiros que alguém tentaria. */
export function isEasyPin(pin: string) {
  return /^(\d)\1{3}$/.test(pin) || '01234567890'.includes(pin) || '09876543210'.includes(pin);
}

/** Mensagem pronta para enviar junto com o link. */
export function pinLinkMessage(input: { name: string; teamName: string; url: string }) {
  const firstName = input.name.trim().split(/\s+/)[0];
  return `Oi, ${firstName}! Este é o seu acesso à equipe de ${input.teamName}. Toque no link para criar seu PIN e entrar: ${input.url}\n\nO link vale por 24 horas e só funciona uma vez.`;
}
