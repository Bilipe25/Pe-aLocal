import { storeWhatsappUrl } from '@/lib/storefront/whatsapp';
import { formatCurrency } from '@/lib/utils';

/** Endereços muito longos falham ao abrir o WhatsApp: acima disto vai só o resumo. */
const MAX_DETAILS_LENGTH = 2_800;

interface WhatsappOrderInput {
  modality: 'DELIVERY' | 'PICKUP' | 'DINE_IN';
  deliveryAddress: string | null;
  scheduledLabel: string | null;
  items: {
    productName: string;
    quantity: number;
    itemTotal: number;
    notes: string | null;
    options: { optionName: string }[];
  }[];
  subtotal: number;
  deliveryFee: number;
  discounts: { label: string; amount: number }[];
  total: number;
  notes: string | null;
  paymentMethod: 'PIX' | 'CASH' | 'CARD_ON_DELIVERY' | 'CARD_IN_PERSON';
  changeFor: number | null;
}

/** Parte da mensagem que vem do pedido gravado, para bater com o painel da loja. */
export interface OrderWhatsapp {
  phone: string;
  details: string;
  /** `null` no Pix: a situação muda com a tela aberta e quem a sabe é a confirmação. */
  payment: string | null;
}

/** Texto de cliente ou de cadastro em uma linha só e sem mexer no negrito da mensagem. */
function plain(value: string) {
  return value
    .replace(/[*_~`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function itemLines(item: WhatsappOrderInput['items'][number], compact: boolean) {
  const lines = [
    `${item.quantity}x ${plain(item.productName)} - ${formatCurrency(item.itemTotal)}`,
  ];
  if (compact) return lines;
  if (item.options.length > 0) {
    lines.push(`   ${item.options.map((option) => plain(option.optionName)).join(', ')}`);
  }
  if (item.notes?.trim()) lines.push(`   Obs.: ${plain(item.notes)}`);
  return lines;
}

function buildDetails(order: WhatsappOrderInput, compact: boolean) {
  const place =
    order.modality === 'DELIVERY'
      ? `*Entrega:* ${plain(order.deliveryAddress ?? '') || 'endereço a combinar'}`
      : '*Retirada na loja*';
  const amounts = [
    ...(order.deliveryFee > 0 || order.discounts.length > 0
      ? [`Subtotal: ${formatCurrency(order.subtotal)}`]
      : []),
    ...(order.deliveryFee > 0 ? [`Entrega: ${formatCurrency(order.deliveryFee)}`] : []),
    ...order.discounts.map(
      (discount) => `${plain(discount.label)}: -${formatCurrency(discount.amount)}`,
    ),
    `*Total: ${formatCurrency(order.total)}*`,
  ];
  return [
    [place, ...(order.scheduledLabel ? [`*Agendado para:* ${order.scheduledLabel}`] : [])],
    ['*Itens*', ...order.items.flatMap((item) => itemLines(item, compact))],
    ...(compact ? [['Pedido grande: opções e observações estão no painel.']] : []),
    ...(order.notes?.trim() ? [[`*Observação:* ${plain(order.notes)}`]] : []),
    amounts,
  ]
    .map((lines) => lines.join('\n'))
    .join('\n\n');
}

function paymentText(order: WhatsappOrderInput) {
  if (order.paymentMethod === 'PIX') return null;
  const when = order.modality === 'DELIVERY' ? 'na entrega' : 'na retirada';
  if (order.paymentMethod !== 'CASH') return `Cartão ${when}`;
  return `Dinheiro ${when}${order.changeFor ? `, troco para ${formatCurrency(order.changeFor)}` : ', sem troco'}`;
}

/** `null` quando a loja não tem um WhatsApp válido. */
export function buildOrderWhatsapp(
  phone: string | null | undefined,
  order: WhatsappOrderInput,
): OrderWhatsapp | null {
  if (!phone || !storeWhatsappUrl(phone, '')) return null;
  const full = buildDetails(order, false);
  return {
    phone,
    details: full.length > MAX_DETAILS_LENGTH ? buildDetails(order, true) : full,
    payment: paymentText(order),
  };
}

export function orderWhatsappUrl(
  whatsapp: OrderWhatsapp,
  order: {
    kind: 'SENT' | 'PAID' | 'PIX_REPORTED';
    orderNumber: number;
    storeName?: string | null;
    customerName?: string | null;
  },
) {
  const payment =
    whatsapp.payment ??
    (order.kind === 'PAID'
      ? 'Pix, pago pelo site'
      : order.kind === 'PIX_REPORTED'
        ? 'Pix, o cliente informou que pagou'
        : 'Pix');
  const customer = plain(order.customerName ?? '');
  const message = [
    `*Pedido #${order.orderNumber}*${order.storeName ? ` - ${plain(order.storeName)}` : ''}`,
    `${customer ? `*Cliente:* ${customer}\n` : ''}${whatsapp.details}`,
    `*Pagamento:* ${payment}`,
    // Evita preparar duas vezes e lembra que o texto pode ter sido editado no envio.
    '_Este pedido já está no painel da loja. Confira por lá antes de preparar._',
  ].join('\n\n');
  return storeWhatsappUrl(whatsapp.phone, message);
}
