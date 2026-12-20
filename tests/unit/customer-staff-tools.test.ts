import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/server/database/client', () => ({ getDb: vi.fn() }));

import { missYouMessage, missYouWhatsappHref } from '@/domain/customers/miss-you-message';
import {
  hasCustomerListFilters,
  normalizeCustomerTags,
  parseCustomerListFilters,
} from '@/server/services/customers-v1.service';
import { isCustomerPhoneBlocked } from '@/server/services/customer-block.service';

describe('ferramentas da ficha do cliente', () => {
  it('limpa marcadores: sem repetidos, curtos e no máximo 8', () => {
    expect(
      normalizeCustomerTags([' VIP ', 'vip', '', 'Alergia   a amendoim', ...'abcdefghij'.split('')]),
    ).toEqual(['VIP', 'Alergia a amendoim', 'a', 'b', 'c', 'd', 'e', 'f']);
    expect(normalizeCustomerTags(['x'.repeat(40)])[0]).toHaveLength(24);
  });

  it('lê filtros da URL e ignora valores inválidos', () => {
    expect(
      parseCustomerListFilters({
        periodo: '30',
        pagamento: 'PIX',
        ticket: '49,90',
        bairro: ' Centro ',
        produto: 'X-Bacon',
      }),
    ).toEqual({
      periodDays: 30,
      paymentMethod: 'PIX',
      minAverageTicket: 4990,
      neighborhood: 'Centro',
      product: 'X-Bacon',
    });
    const invalid = parseCustomerListFilters({ periodo: '999', pagamento: 'BOLETO', ticket: '-5' });
    expect(invalid).toEqual({
      periodDays: null,
      paymentMethod: null,
      minAverageTicket: null,
      neighborhood: null,
      product: null,
    });
    expect(hasCustomerListFilters(invalid)).toBe(false);
  });

  it('monta a mensagem "Sentimos sua falta" com o primeiro nome e o link', () => {
    const message = missYouMessage({
      customerName: 'Maria Souza',
      storeName: 'Burger do Zé',
      menuUrl: 'https://exemplo.com/burger',
    });
    expect(message).toContain('Oi, Maria!');
    expect(message).toContain('Burger do Zé');
    expect(message).toContain('https://exemplo.com/burger');
    expect(missYouWhatsappHref('5511999999999', 'oi & tchau')).toBe(
      'https://wa.me/5511999999999?text=oi%20%26%20tchau',
    );
  });

  it('confere bloqueio pelo telefone dentro da empresa', async () => {
    const findFirst = vi.fn().mockResolvedValue({ id: 'profile-1' });
    await expect(
      isCustomerPhoneBlocked({ customerProfile: { findFirst } } as never, 'tenant-a', '5511999999999'),
    ).resolves.toBe(true);
    expect(findFirst).toHaveBeenCalledWith({
      where: {
        tenantId: 'tenant-a',
        blockedAt: { not: null },
        customer: { tenantId: 'tenant-a', phoneNormalized: '5511999999999' },
      },
      select: { id: true },
    });
  });
});
