import { describe, expect, it } from 'vitest';

import { shouldShowAcceptanceDelayNotice } from '@/domain/orders/acceptance-delay';
import { storeWhatsappUrl } from '@/lib/storefront/whatsapp';

const placedAt = '2026-12-07T12:00:00.000Z';
const at = (minutes: number) => Date.parse(placedAt) + minutes * 60_000;

describe('aviso de pedido ainda não confirmado', () => {
  it('aparece depois de 10 minutos aguardando a loja', () => {
    const state = { status: 'PENDING', statusChangedAt: placedAt };
    expect(shouldShowAcceptanceDelayNotice(state, at(9))).toBe(false);
    expect(shouldShowAcceptanceDelayNotice(state, at(10))).toBe(true);
  });

  it('não aparece depois do aceite, para agendados nem antes do relógio (servidor)', () => {
    expect(
      shouldShowAcceptanceDelayNotice({ status: 'CONFIRMED', statusChangedAt: placedAt }, at(30)),
    ).toBe(false);
    expect(
      shouldShowAcceptanceDelayNotice(
        { status: 'PENDING', statusChangedAt: placedAt, estimate: { scheduled: true } },
        at(30),
      ),
    ).toBe(false);
    expect(
      shouldShowAcceptanceDelayNotice({ status: 'PENDING', statusChangedAt: placedAt }, 0),
    ).toBe(false);
  });
});

describe('link de WhatsApp da loja', () => {
  it('monta o link com a mensagem para números brasileiros', () => {
    expect(storeWhatsappUrl('(11) 98765-4321', 'Olá! Pedido #0061')).toBe(
      'https://wa.me/5511987654321?text=Ol%C3%A1!%20Pedido%20%230061',
    );
  });

  it('sem número válido não oferece o botão', () => {
    expect(storeWhatsappUrl(null, 'oi')).toBeNull();
    expect(storeWhatsappUrl('123', 'oi')).toBeNull();
  });
});
