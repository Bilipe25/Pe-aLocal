import { normalizePixKey, validatePixKey, type PixKeyKind } from '@/lib/brazil';

/**
 * BR Code estático do Pix (padrão EMV do Banco Central), com valor fixo.
 *
 * É o mesmo texto que os bancos leem no QR Code e no "Pix copia e cola": o
 * cliente não precisa digitar chave nem valor. Funciona com a chave da própria
 * loja, sem provedor de pagamento; a loja continua conferindo o recebimento.
 */

const PIX_KEY_KINDS = new Set<PixKeyKind>(['CPF', 'CNPJ', 'EMAIL', 'PHONE', 'RANDOM']);

function field(id: string, value: string) {
  return `${id}${String(value.length).padStart(2, '0')}${value}`;
}

/** Só letras, números e espaço, sem acento: o que todo leitor de Pix aceita. */
function plainText(value: string, maxLength: number) {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength)
    .trim();
}

/** CRC16-CCITT (polinômio 0x1021, início 0xFFFF), exigido no campo 63. */
export function pixCrc16(payload: string) {
  let crc = 0xffff;
  for (let index = 0; index < payload.length; index += 1) {
    crc ^= payload.charCodeAt(index) << 8;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

export interface StaticPixInput {
  keyType: string | null;
  key: string | null;
  /** Nome do recebedor (até 25 caracteres no código). */
  recipientName: string | null;
  /** Cidade do recebedor (até 15 caracteres no código). */
  city: string | null;
  amountCents: number;
  /** Identificador mostrado no extrato do lojista, ex.: "PEDIDO0067". */
  reference?: string | null;
}

/** Devolve o "Pix copia e cola", ou `null` se faltar dado para montar um código válido. */
export function buildStaticPixPayload(input: StaticPixInput): string | null {
  if (!input.keyType || !input.key || !PIX_KEY_KINDS.has(input.keyType as PixKeyKind)) {
    return null;
  }
  const keyType = input.keyType as PixKeyKind;
  if (!validatePixKey(keyType, input.key)) return null;
  if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) return null;

  const name = plainText(input.recipientName ?? '', 25);
  const city = plainText(input.city ?? '', 15);
  if (!name || !city) return null;

  const reference = plainText(input.reference ?? '', 25).replace(/ /g, '') || '***';
  const amount = (input.amountCents / 100).toFixed(2);

  const payload =
    field('00', '01') +
    field('26', field('00', 'br.gov.bcb.pix') + field('01', normalizePixKey(keyType, input.key))) +
    field('52', '0000') +
    field('53', '986') +
    field('54', amount) +
    field('58', 'BR') +
    field('59', name) +
    field('60', city) +
    field('62', field('05', reference)) +
    '6304';

  return payload + pixCrc16(payload);
}
