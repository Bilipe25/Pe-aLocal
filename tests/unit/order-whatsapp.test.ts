import { describe, expect, it } from 'vitest';

import { buildOrderWhatsapp, orderWhatsappUrl } from '@/lib/orders/order-whatsapp';

const order: Parameters<typeof buildOrderWhatsapp>[1] = {
  modality: 'DELIVERY',
  deliveryAddress: 'Rua das Flores, 120 — Centro',
  scheduledLabel: null,
  items: [
    {
      productName: 'X-Burguer',
      quantity: 2,
      itemTotal: 4000,
      notes: 'sem\ncebola *por favor*',
      options: [{ optionName: 'Bacon' }, { optionName: 'Ao ponto' }],
    },
    { productName: 'Suco', quantity: 1, itemTotal: 800, notes: null, options: [] },
  ],
  subtotal: 4800,
  deliveryFee: 500,
  discounts: [{ label: 'Cupom BEMVINDO', amount: 300 }],
  total: 5000,
  notes: 'Portão azul',
  paymentMethod: 'CASH',
  changeFor: 10000,
};
const sent = { kind: 'SENT' as const, orderNumber: 128, storeName: 'Loja Um', customerName: 'Ana' };
const text = (url: string | null) =>
  new URL(url!).searchParams.get('text')!.replace(/\u00a0/g, ' ');

describe('pedido no WhatsApp da loja', () => {
  it('manda o pedido inteiro, organizado, para o número da loja', () => {
    const url = orderWhatsappUrl(buildOrderWhatsapp('(85) 99999-9999', order)!, sent);
    expect(url).toMatch(/^https:\/\/wa\.me\/5585999999999\?text=/);
    expect(text(url)).toBe(
      [
        '*Pedido #128* - Loja Um',
        '',
        '*Cliente:* Ana',
        '*Entrega:* Rua das Flores, 120 — Centro',
        '',
        '*Itens*',
        '2x X-Burguer - R$ 40,00',
        '   Bacon, Ao ponto',
        '   Obs.: sem cebola por favor',
        '1x Suco - R$ 8,00',
        '',
        '*Observação:* Portão azul',
        '',
        'Subtotal: R$ 48,00',
        'Entrega: R$ 5,00',
        'Cupom BEMVINDO: -R$ 3,00',
        '*Total: R$ 50,00*',
        '',
        '*Pagamento:* Dinheiro na entrega, troco para R$ 100,00',
        '',
        '_Este pedido já está no painel da loja. Confira por lá antes de preparar._',
      ].join('\n'),
    );
  });

  it('retirada agendada, sem nome conhecido e no cartão', () => {
    const whatsapp = buildOrderWhatsapp('85999999999', {
      ...order,
      modality: 'PICKUP',
      deliveryAddress: null,
      deliveryFee: 0,
      discounts: [],
      scheduledLabel: 'Sexta, 19:00 às 19:30',
      paymentMethod: 'CARD_ON_DELIVERY',
      changeFor: null,
    })!;
    const message = text(orderWhatsappUrl(whatsapp, { ...sent, customerName: null }));
    expect(message).toContain('*Retirada na loja*\n*Agendado para:* Sexta, 19:00 às 19:30');
    expect(message).toContain('*Pagamento:* Cartão na retirada');
    expect(message).not.toMatch(/Cliente|Subtotal|Entrega/);
  });

  it('no Pix, diz a situação de agora e não a de quando a página abriu', () => {
    const whatsapp = buildOrderWhatsapp('85999999999', { ...order, paymentMethod: 'PIX' })!;
    expect(whatsapp.payment).toBeNull();
    expect(text(orderWhatsappUrl(whatsapp, { ...sent, kind: 'PAID' }))).toContain('Pix, pago');
    expect(text(orderWhatsappUrl(whatsapp, { ...sent, kind: 'PIX_REPORTED' }))).toContain(
      'Pix, o cliente informou que pagou',
    );
  });

  it('pedido enorme vai resumido e avisa; número inválido não gera botão', () => {
    const items = Array.from({ length: 60 }, () => order.items[0]!);
    const whatsapp = buildOrderWhatsapp('85999999999', { ...order, items })!;
    expect(whatsapp.details).toContain('opções e observações estão no painel');
    expect(whatsapp.details).not.toContain('Bacon');
    expect(buildOrderWhatsapp('123', order)).toBeNull();
    expect(buildOrderWhatsapp(null, order)).toBeNull();
  });
});
