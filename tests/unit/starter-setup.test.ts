import { describe, expect, it, vi } from 'vitest';

import { STARTER_MENUS, STARTER_SEGMENTS, starterMenuFor } from '@/content/starter-menus';
import { MARKETING_SEGMENTS } from '@/content/segments';
import { selfSignupProfileSchema } from '@/schemas/self-signup';
import { createStarterSetup } from '@/server/services/self-signup.service';

function fakeTx() {
  return {
    storeSettings: { update: vi.fn() },
    openingHour: { createMany: vi.fn() },
    category: { createMany: vi.fn() },
    product: { createMany: vi.fn() },
    productOptionGroup: { createMany: vi.fn() },
    productOption: { createMany: vi.fn() },
  };
}

describe('loja nova já preparada', () => {
  it('tem cardápio de exemplo para cada segmento divulgado no site', () => {
    for (const segment of MARKETING_SEGMENTS) {
      expect(STARTER_SEGMENTS).toContain(segment.slug);
      expect(starterMenuFor(segment.slug).length).toBeGreaterThan(0);
    }
    expect(starterMenuFor('outro')).toEqual([]);
    expect(starterMenuFor(undefined)).toEqual([]);
  });

  it('cria horário, pagamentos e o cardápio de exemplo com adicionais', async () => {
    const tx = fakeTx();
    await createStarterSetup(tx as never, {
      tenantId: 't1',
      storeId: 's1',
      segment: 'hamburgueria',
    });

    // Pix fica desligado até o lojista cadastrar a chave (senão bloqueia a abertura).
    expect(tx.storeSettings.update).toHaveBeenCalledWith({
      where: { storeId: 's1' },
      data: { acceptsPix: false, acceptsCash: true, acceptsCardOnDelivery: true },
    });
    const hours = tx.openingHour.createMany.mock.calls[0][0].data;
    expect(hours).toHaveLength(6);
    expect(hours.map((h: { dayOfWeek: string }) => h.dayOfWeek)).not.toContain('MONDAY');
    expect(hours[0]).toMatchObject({ storeId: 's1', openTime: '18:00', closeTime: '23:00' });

    const categories = tx.category.createMany.mock.calls[0][0].data;
    const products = tx.product.createMany.mock.calls[0][0].data;
    expect(categories).toHaveLength(STARTER_MENUS.hamburgueria.length);
    expect(products.every((p: { tenantId: string }) => p.tenantId === 't1')).toBe(true);
    const categoryIds = new Set(categories.map((c: { id: string }) => c.id));
    expect(products.every((p: { categoryId: string }) => categoryIds.has(p.categoryId))).toBe(true);
    const groups = tx.productOptionGroup.createMany.mock.calls[0][0].data;
    const productIds = new Set(products.map((p: { id: string }) => p.id));
    expect(groups.every((g: { productId: string }) => productIds.has(g.productId))).toBe(true);
    expect(tx.productOption.createMany).toHaveBeenCalled();
  });

  it('sem tipo de negócio, prepara a loja mas não inventa cardápio', async () => {
    const tx = fakeTx();
    await createStarterSetup(tx as never, { tenantId: 't1', storeId: 's1' });
    expect(tx.openingHour.createMany).toHaveBeenCalled();
    expect(tx.category.createMany).not.toHaveBeenCalled();
  });

  it('aceita cadastros pendentes feitos antes da pergunta do tipo de negócio', () => {
    const parsed = selfSignupProfileSchema.safeParse({
      storeName: 'Loja antiga',
      phone: '85988881111',
      plan: 'ESSENTIAL',
    });
    expect(parsed.success).toBe(true);
  });
});
