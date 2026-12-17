import { describe, expect, it } from 'vitest';

import { parseCatalogImport, parsePriceToCents } from '@/domain/catalog/csv-import';
import { adjustPriceCents } from '@/domain/catalog/price-adjust';
import {
  describeCategorySchedule,
  isCategoryAvailableAt,
  timeToMinute,
} from '@/domain/catalog/category-schedule';
import { CATALOG_TEMPLATES } from '@/domain/catalog/templates';

describe('parsePriceToCents', () => {
  it('aceita os formatos usados no Brasil', () => {
    expect(parsePriceToCents('29,90')).toBe(2990);
    expect(parsePriceToCents('R$ 29,90')).toBe(2990);
    expect(parsePriceToCents('29.90')).toBe(2990);
    expect(parsePriceToCents('1.234,56')).toBe(123456);
    expect(parsePriceToCents('1.234')).toBe(123400);
    expect(parsePriceToCents('12')).toBe(1200);
  });

  it('recusa textos que não são preço', () => {
    expect(parsePriceToCents('')).toBeNull();
    expect(parsePriceToCents('abc')).toBeNull();
    expect(parsePriceToCents('-5')).toBeNull();
    expect(parsePriceToCents('1,234')).toBeNull();
  });
});

describe('parseCatalogImport', () => {
  it('lê CSV com ; e cabeçalho, inclusive aspas', () => {
    const result = parseCatalogImport(
      'Categoria;Produto;Descrição;Preço\nLanches;X-Burguer;"Pão; carne";24,90\nBebidas;Água;;4\n',
    );
    expect(result.errors).toEqual([]);
    expect(result.rows).toEqual([
      {
        line: 2,
        category: 'Lanches',
        name: 'X-Burguer',
        description: 'Pão; carne',
        priceCents: 2490,
      },
      { line: 3, category: 'Bebidas', name: 'Água', description: '', priceCents: 400 },
    ]);
  });

  it('lê linhas coladas do Excel (tab), sem cabeçalho e sem descrição', () => {
    const result = parseCatalogImport('Lanches\tX-Salada\t26,90');
    expect(result.rows[0]).toMatchObject({ name: 'X-Salada', priceCents: 2690, description: '' });
  });

  it('aponta a linha com problema e segue com as demais', () => {
    const result = parseCatalogImport(
      'Categoria,Produto,Preço\nLanches,X,10\nLanches,X-Tudo,abc\nLanches,X-Egg,12',
    );
    expect(result.rows.map((row) => row.name)).toEqual(['X-Egg']);
    expect(result.errors.map((error) => error.line)).toEqual([2, 3]);
  });

  it('exige as colunas obrigatórias no cabeçalho', () => {
    const result = parseCatalogImport('Categoria;Nome do item;Valor\nLanches;X;10');
    expect(result.rows).toEqual([]);
    expect(result.errors[0]?.line).toBe(1);
  });
});

describe('adjustPriceCents', () => {
  it('aplica o percentual e arredonda para ,90 quando pedido', () => {
    expect(adjustPriceCents(2990, 10)).toBe(3289);
    expect(adjustPriceCents(2990, 10, 'END_90')).toBe(3290);
    expect(adjustPriceCents(2490, 10, 'END_90')).toBe(2790);
    expect(adjustPriceCents(1000, -10, 'END_90')).toBe(890);
    expect(adjustPriceCents(100, -50, 'END_90')).toBe(90);
    expect(adjustPriceCents(0, 10, 'END_90')).toBe(0);
  });
});

describe('horário da categoria', () => {
  const breakfast = {
    availableWeekdays: ['MONDAY', 'TUESDAY'] as const,
    availableStartMinute: timeToMinute('06:00'),
    availableEndMinuteExclusive: timeToMinute('11:00'),
  };

  it('sem horário a categoria aparece sempre', () => {
    expect(isCategoryAvailableAt({}, 'America/Sao_Paulo')).toBe(true);
  });

  it('respeita dia e hora no fuso da loja', () => {
    // Segunda, 15/06/2026, 09:00 em São Paulo (12:00 UTC).
    expect(
      isCategoryAvailableAt(breakfast, 'America/Sao_Paulo', new Date('2026-06-15T12:00:00Z')),
    ).toBe(true);
    // Segunda às 12:00 em São Paulo: fora da janela.
    expect(
      isCategoryAvailableAt(breakfast, 'America/Sao_Paulo', new Date('2026-06-15T15:00:00Z')),
    ).toBe(false);
    // Quarta às 09:00: dia fora da lista.
    expect(
      isCategoryAvailableAt(breakfast, 'America/Sao_Paulo', new Date('2026-06-17T12:00:00Z')),
    ).toBe(false);
  });

  it('descreve o horário para o lojista e para o cliente', () => {
    expect(describeCategorySchedule(breakfast)).toBe('Seg, Ter · 06:00 às 11:00');
    expect(describeCategorySchedule({})).toBeNull();
  });
});

describe('modelos de cardápio', () => {
  it('têm preços válidos e grupos coerentes', () => {
    for (const template of CATALOG_TEMPLATES) {
      for (const category of template.categories) {
        for (const product of category.products) {
          expect(product.price).toBeGreaterThanOrEqual(0);
          for (const group of product.groups ?? []) {
            expect(group.minSelections).toBeLessThanOrEqual(group.maxSelections);
            expect(group.options.length).toBeGreaterThanOrEqual(group.minSelections);
          }
        }
      }
    }
  });

  it('a pizza do modelo cobra pelo tamanho escolhido', () => {
    const pizza = CATALOG_TEMPLATES.find((template) => template.key === 'pizza')!.categories[0]!
      .products[0]!;
    const sizes = pizza.groups!.find((group) => group.kind === 'SIZE')!.options.map((o) => o.name);
    const flavors = pizza.groups!.find((group) => group.pricingMode === 'AVERAGE')!.options;
    for (const flavor of flavors) {
      expect(Object.keys(flavor.sizePrices ?? {})).toEqual(sizes);
    }
  });
});
