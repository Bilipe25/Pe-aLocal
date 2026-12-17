import { describe, expect, it } from 'vitest';

import {
  buildBatchDescriptionPrompt,
  buildMenuImportPrompt,
  menuImportInputSchema,
  parseBatchDescriptions,
  parseMenuImportOutput,
  pricesInText,
  reviewCatalog,
  type ReviewProduct,
} from '@/domain/ai/catalog-assist';

const SOURCE = `🍔 LANCHES
X-Burguer ....... R$ 18,00
Pão, carne e queijo
X-Bacon - 22,90
🥤 BEBIDAS
Coca lata 6`;

describe('importar cardápio de texto', () => {
  it('pede planilha com ; e espera mais tempo que um texto curto', () => {
    const prompt = buildMenuImportPrompt(SOURCE);
    expect(prompt.system).toContain('Categoria;Produto;Descrição;Preço');
    expect(prompt.user).toContain('X-Bacon - 22,90');
    expect(prompt.temperature).toBe(0);
    expect(prompt.timeoutMs).toBeGreaterThan(20_000);
  });

  it('acha os valores do texto em centavos', () => {
    const prices = pricesInText(SOURCE);
    expect(prices.has(1800)).toBe(true);
    expect(prices.has(2290)).toBe(true);
    expect(prices.has(600)).toBe(true);
    expect(prices.has(1990)).toBe(false);
  });

  it('lê a resposta da IA, ignora comentários e marca preço que não está no texto', () => {
    const raw = [
      'Aqui está:',
      '```csv',
      'Categoria;Produto;Descrição;Preço',
      'Lanches;X-Burguer;Pão, carne e queijo;18,00',
      'Lanches;X-Bacon;;22,90',
      'Lanches;X-Bacon;;22,90',
      'Bebidas;Coca lata;;6,00',
      'Bebidas;Suco;;7,50',
      'Bebidas;Sem preço;;',
      '```',
    ].join('\n');
    const { rows, skippedLines } = parseMenuImportOutput(raw, SOURCE);
    expect(rows.map((row) => row.name)).toEqual(['X-Burguer', 'X-Bacon', 'Coca lata', 'Suco']);
    expect(rows[0]).toMatchObject({ category: 'Lanches', priceCents: 1800, priceInText: true });
    expect(rows.find((row) => row.name === 'Suco')?.priceInText).toBe(false);
    expect(skippedLines).toBe(1);
  });

  it('recusa texto curto ou grande demais', () => {
    expect(menuImportInputSchema.safeParse({ text: 'curto' }).success).toBe(false);
    expect(menuImportInputSchema.safeParse({ text: 'x'.repeat(6001) }).success).toBe(false);
  });
});

describe('descrições em lote', () => {
  it('numera os produtos e ajusta o tamanho da resposta', () => {
    const prompt = buildBatchDescriptionPrompt([
      { name: 'X-Bacon', category: 'Lanches' },
      { name: 'Batata', category: 'Porções' },
    ]);
    expect(prompt.user).toBe('1|X-Bacon (categoria: Lanches)\n2|Batata (categoria: Porções)');
    expect(prompt.maxTokens).toBe(180);
  });

  it('lê "número|texto", limpa e ignora linhas estranhas', () => {
    const result = parseBatchDescriptions(
      'Claro!\n1| "Hambúrguer com bacon crocante e queijo derretido."\n2) Porção crocante para dividir.\n9|fora da lista\n2|repetida',
      2,
    );
    expect(result.get(0)).toBe('Hambúrguer com bacon crocante e queijo derretido.');
    expect(result.get(1)).toBe('Porção crocante para dividir.');
    expect(result.size).toBe(2);
  });
});

describe('revisão do cardápio', () => {
  const product = (overrides: Partial<ReviewProduct>): ReviewProduct => ({
    id: overrides.name ?? 'p',
    name: 'Produto',
    description: 'Descrição completa do produto.',
    hasImage: true,
    priceCents: 1000,
    hasPricedOptions: false,
    ...overrides,
  });

  it('aponta o que falta e calcula quanto está completo', () => {
    const review = reviewCatalog([
      {
        id: 'c1',
        name: 'Lanches',
        products: [
          product({ name: 'X-Bacon' }),
          product({ name: 'X-SALADA ESPECIAL', hasImage: false }),
          product({ name: 'Pizza', priceCents: 0, hasPricedOptions: true, description: null }),
          product({ name: 'Brinde', priceCents: 0, description: 'Curta' }),
        ],
      },
      { id: 'c2', name: 'Sobremesas', products: [] },
    ]);
    const byId = Object.fromEntries(review.issues.map((issue) => [issue.id, issue.items]));
    expect(review.productCount).toBe(4);
    expect(review.completePercent).toBe(50);
    expect(byId.NO_IMAGE?.map((item) => item.name)).toEqual(['X-SALADA ESPECIAL']);
    expect(byId.NO_DESCRIPTION?.map((item) => item.name)).toEqual(['Pizza']);
    expect(byId.ZERO_PRICE?.map((item) => item.name)).toEqual(['Brinde']);
    expect(byId.SHORT_DESCRIPTION?.map((item) => item.name)).toEqual(['Brinde']);
    expect(byId.SHOUTING_NAME?.map((item) => item.name)).toEqual(['X-SALADA ESPECIAL']);
    expect(byId.EMPTY_CATEGORY?.[0]).toMatchObject({ name: 'Sobremesas', kind: 'category' });
    expect(review.issues[0]!.priority).toBe(1);
  });

  it('cardápio em ordem não tem pendências', () => {
    const review = reviewCatalog([
      { id: 'c1', name: 'Lanches', products: [product({ name: 'X-Bacon' })] },
    ]);
    expect(review.issues).toEqual([]);
    expect(review.completePercent).toBe(100);
  });
});
