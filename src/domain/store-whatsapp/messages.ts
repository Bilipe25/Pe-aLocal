/**
 * Textos prontos para o WhatsApp Business. O link fica entre dois trechos e
 * nunca faz parte do que o lojista digita, então não dá para apagá-lo.
 */
export const WHATSAPP_MESSAGE_KINDS = ['WELCOME', 'CLOSED', 'SHORTCUT'] as const;
export type WhatsappMessageKind = (typeof WHATSAPP_MESSAGE_KINDS)[number];

/** Vale para a mensagem inteira, com o link. */
export const WHATSAPP_MESSAGE_MAX_LENGTH = 500;

export interface WhatsappMessageParts {
  before: string;
  after: string;
}

export interface WhatsappStoreInfo {
  name: string;
  menuUrl: string;
  deliveryEnabled: boolean;
}

/** O que está guardado de uma mensagem; sem linha no banco, é tudo nulo. */
export interface StoredWhatsappMessage {
  customBefore: string | null;
  customAfter: string | null;
  activatedAt: Date | null;
  activatedText: string | null;
  activatedStoreName: string | null;
}

/**
 * COPY_AGAIN: o texto daqui mudou depois de ativar.
 * OLD_NAME: o texto editado ainda cita o nome antigo; copiar de novo não basta.
 */
export type WhatsappMessageWarning = 'COPY_AGAIN' | 'OLD_NAME';

export interface WhatsappMessageView {
  kind: WhatsappMessageKind;
  parts: WhatsappMessageParts;
  originalParts: WhatsappMessageParts;
  text: string;
  activated: boolean;
  warning: WhatsappMessageWarning | null;
  /** Texto editado que ainda fala da taxa em loja sem entrega. */
  mentionsDeliveryFee: boolean;
}

export function originalWhatsappMessage(
  kind: WhatsappMessageKind,
  store: Pick<WhatsappStoreInfo, 'name' | 'deliveryEnabled'>,
): WhatsappMessageParts {
  switch (kind) {
    case 'WELCOME':
      return {
        before: `Oi! Você está falando com ${store.name}. O jeito mais rápido de pedir é pelo nosso cardápio:`,
        after: 'Se precisar de ajuda, é só escrever aqui.',
      };
    case 'CLOSED':
      return {
        before: 'Oi! Agora estamos fechados. Veja nossos horários e o cardápio aqui:',
        after: 'Respondemos assim que abrir.',
      };
    case 'SHORTCUT':
      return {
        before: store.deliveryEnabled
          ? 'Peça por aqui, já com os preços e a taxa de entrega:'
          : 'Peça por aqui, já com os preços:',
        after: '',
      };
  }
}

/** Só texto simples: tira caracteres invisíveis de controle e linhas em branco demais. */
export function normalizeWhatsappText(value: string) {
  return value
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f\u2028\u2029]/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function normalizeWhatsappParts(parts: WhatsappMessageParts): WhatsappMessageParts {
  return {
    before: normalizeWhatsappText(parts.before),
    after: normalizeWhatsappText(parts.after),
  };
}

export function composeWhatsappMessage(parts: WhatsappMessageParts, menuUrl: string) {
  const { before, after } = normalizeWhatsappParts(parts);
  return [before, menuUrl, after].filter(Boolean).join('\n');
}

/** Conta como a pessoa vê e como o banco guarda: um emoji simples vale um. */
export function whatsappMessageLength(text: string) {
  return [...text].length;
}

export function sameWhatsappParts(a: WhatsappMessageParts, b: WhatsappMessageParts) {
  const left = normalizeWhatsappParts(a);
  const right = normalizeWhatsappParts(b);
  return left.before === right.before && left.after === right.after;
}

function includesName(text: string, name: string) {
  return text.toLocaleLowerCase('pt-BR').includes(name.toLocaleLowerCase('pt-BR'));
}

export function describeWhatsappMessage(
  kind: WhatsappMessageKind,
  stored: StoredWhatsappMessage | null,
  store: WhatsappStoreInfo,
): WhatsappMessageView {
  const originalParts = originalWhatsappMessage(kind, store);
  const edited = stored?.customBefore != null && stored.customAfter != null;
  const parts = edited
    ? { before: stored.customBefore!, after: stored.customAfter! }
    : originalParts;
  const text = composeWhatsappMessage(parts, store.menuUrl);
  const activated = Boolean(stored?.activatedAt);
  const oldName = stored?.activatedStoreName;
  const typed = `${parts.before}\n${parts.after}`;

  let warning: WhatsappMessageWarning | null = null;
  if (activated) {
    // Um nome novo que contém o antigo ("Burger" → "Burger do Zé") não é nome velho.
    const usesOldName =
      edited &&
      oldName &&
      oldName !== store.name &&
      includesName(typed, oldName) &&
      !includesName(typed, store.name);
    if (usesOldName) warning = 'OLD_NAME';
    else if (stored?.activatedText !== text) warning = 'COPY_AGAIN';
  }

  return {
    kind,
    parts,
    originalParts,
    text,
    activated,
    warning,
    mentionsDeliveryFee: edited && !store.deliveryEnabled && includesName(typed, 'taxa de entrega'),
  };
}
