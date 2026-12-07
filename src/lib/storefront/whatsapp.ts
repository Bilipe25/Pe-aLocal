import { normalizePhone } from '@/lib/brazil';

/** Link do WhatsApp da loja com mensagem pronta; null se o número não for válido. */
export function storeWhatsappUrl(phone: string | null | undefined, message: string) {
  const normalized = phone ? normalizePhone(phone) : '';
  return /^55\d{10,11}$/.test(normalized)
    ? `https://wa.me/${normalized}?text=${encodeURIComponent(message)}`
    : null;
}
