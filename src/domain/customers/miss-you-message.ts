/**
 * Mensagem pronta "Sentimos sua falta", enviada pelo WhatsApp do próprio
 * lojista (sem custo de canal). Texto curto, sem promessa de desconto.
 */
export function missYouMessage(input: {
  customerName: string;
  storeName: string;
  menuUrl?: string | null;
}) {
  const firstName = input.customerName.trim().split(/\s+/u)[0] ?? '';
  const greeting = firstName ? `Oi, ${firstName}!` : 'Oi!';
  const link = input.menuUrl ? `\n\nNosso cardápio: ${input.menuUrl}` : '';
  return `${greeting} Aqui é do ${input.storeName}. Sentimos sua falta por aqui 🙂 Quando bater a vontade, é só pedir.${link}`;
}

export function missYouWhatsappHref(phoneDigits: string, message: string) {
  return `https://wa.me/${phoneDigits}?text=${encodeURIComponent(message)}`;
}
