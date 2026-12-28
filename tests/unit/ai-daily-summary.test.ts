import { describe, expect, it } from 'vitest';

import {
  composeDailySummary,
  dailySummaryBase,
  isSafeSummaryText,
  type DailySummaryBase,
} from '@/domain/ai/daily-summary';
import type { StoreFactsInput } from '@/domain/ai/store-insights';

const base: DailySummaryBase = {
  movement: 'Hoje, até 19:40: 11 pedidos e R$ 431,83 em vendas.',
  highlight: 'X-Bacon é o mais vendido de hoje, com 4 unidades.',
  suggestion: 'Confira os pagamentos na tela Pedidos: falta receber R$ 28,80 de hoje.',
  labels: ['Coca-Cola 350ml', 'X-Bacon', '19h–21h'],
};

describe('resumo do dia: os números são do sistema', () => {
  it('usa os comentários da IA e escreve a linha dos números', () => {
    const text = composeDailySummary(
      '- **Destaque:** Coca-Cola 350ml puxou o movimento das 19h–21h.\n- **Para hoje:** Deixe o X-Bacon no topo do Catálogo.',
      base,
    );
    expect(text.split('\n')).toEqual([
      `- **Movimento:** ${base.movement}`,
      '- **Destaque:** Coca-Cola 350ml puxou o movimento das 19h–21h.',
      '- **Para hoje:** Deixe o X-Bacon no topo do Catálogo.',
    ]);
  });

  it('valor inventado e causa inventada não chegam à tela', () => {
    const text = composeDailySummary(
      '- **Movimento:** Você vendeu R$ 9.999,99 hoje.\n- **Destaque:** As vendas caíram por causa da chuva.\n- **Para hoje:** Venda 50 combos.',
      base,
    );
    expect(text).not.toMatch(/9\.999|chuva|50 combos/);
    expect(text).toContain(base.movement);
    expect(text).toContain(base.highlight);
    expect(text).toContain(base.suggestion);
  });

  it('resposta fora do formato vira o resumo do sistema', () => {
    expect(composeDailySummary('Hoje foi ótimo!', base)).toContain(base.highlight);
    expect(composeDailySummary('', base).split('\n')).toHaveLength(3);
  });

  it.each([
    'O movimento dobrou hoje.',
    'Vinte por cento a mais que ontem.',
    'Foram doze pedidos a mais.',
    'Caiu porque a loja abriu tarde.',
    'Subiu graças ao cupom.',
    'X-Bacon vendeu 12 unidades.',
  ])('recusa "%s"', (text) => expect(isSafeSummaryText(text, base.labels)).toBe(false));

  it('palavra que só contém um número não é número', () => {
    expect(isSafeSummaryText('Mostre a sobremesa e o combo milho no topo.', [])).toBe(true);
  });

  it('monta as frases do sistema com o que falta receber e a comparação', () => {
    const report = (changePercent: number | null) => ({
      period: { label: 'Hoje, até 19:40', comparisonLabel: 'Sábado passado, até a mesma hora' },
      summary: {
        orderCount: 11,
        salesCents: 43183,
        pendingCents: 2880,
        comparisons: {
          sales: { direction: changePercent === null ? 'NO_BASE' : 'DOWN', changePercent },
        },
      },
      products: {
        top: [{ productId: 'x', name: 'X-Bacon', quantity: 4, salesCents: 0 }],
        stopped: [],
        addOns: [],
        combos: [],
        movements: [],
      },
      hours: { peak: null, quiet: null },
    });
    const input = (changePercent: number | null) =>
      ({
        today: report(changePercent),
        last7: report(null),
        last30: report(null),
        advanced: true,
        catalog: { unavailable: 0, withoutImage: 0 },
      }) as unknown as StoreFactsInput;
    expect(dailySummaryBase(input(-12.5)).movement).toBe(
      'Hoje, até 19:40: 11 pedidos e R$ 431,83 em vendas. Vendas 12,5% abaixo de sábado passado, até a mesma hora.',
    );
    expect(dailySummaryBase(input(null)).movement).toContain('Ainda não há período anterior');
    expect(dailySummaryBase(input(null)).suggestion).toContain('falta receber R$ 28,80');
    expect(dailySummaryBase(input(null)).highlight).toBe(base.highlight);
  });
});
