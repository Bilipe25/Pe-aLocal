import { describe, expect, it } from 'vitest';

import { buildStaticPixPayload, pixCrc16 } from '@/lib/pix/br-code';

describe('BR Code estático do Pix', () => {
  it('calcula o CRC do exemplo oficial do Banco Central', () => {
    const example =
      '00020126580014br.gov.bcb.pix0136123e4567-e12b-12d1-a456-4266554400005204000053039865802BR5913Fulano de Tal6008BRASILIA62070503***6304';
    expect(pixCrc16(example)).toBe('1D3D');
  });

  it('monta chave, valor, recebedor, cidade e referência', () => {
    const payload = buildStaticPixPayload({
      keyType: 'PHONE',
      key: '(79) 99860-1651',
      recipientName: 'José da Lanchonete Ávila Ltda e Filhos',
      city: 'São Cristóvão do Sul',
      amountCents: 5490,
      reference: 'PEDIDO-0067',
    });

    expect(payload).not.toBeNull();
    expect(payload).toContain('0014br.gov.bcb.pix0114+5579998601651');
    expect(payload).toContain('540554.90');
    expect(payload).toContain('5924Jose da Lanchonete Avila6015');
    expect(payload).toContain('6015Sao Cristovao d');
    expect(payload).toContain('62140510PEDIDO0067');
    expect(payload!.slice(-4)).toBe(pixCrc16(payload!.slice(0, -4)));
  });

  it.each([
    { keyType: null },
    { keyType: 'PHONE', key: '123' },
    { amountCents: 0 },
    { recipientName: '' },
    { city: '  ' },
  ])('não gera código inválido: %o', (override) => {
    expect(
      buildStaticPixPayload({
        keyType: 'EMAIL',
        key: 'loja@exemplo.com',
        recipientName: 'Loja',
        city: 'Aracaju',
        amountCents: 1000,
        ...override,
      }),
    ).toBeNull();
  });
});
