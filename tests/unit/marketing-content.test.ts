import { describe, expect, it } from 'vitest';

import { buildLeadMessage } from '@/components/marketing/lead-form';
import { calculateSavings } from '@/components/marketing/savings-calculator';
import { FAQ_ITEMS, MARKETING_PLANS, findMarketingPlan, whatsappLink } from '@/content/marketing';
import { STORE_PLANS } from '@/domain/entitlements/plans';
import { formatAttribution, parseAttribution } from '@/lib/marketing/analytics';
import { isReservedSlug } from '@/lib/reserved-slugs';

describe('conteúdo da página de vendas', () => {
  it('publica os três planos com os preços decididos e os nomes do domínio', () => {
    expect(MARKETING_PLANS.map((plan) => [plan.key, plan.monthlyPrice])).toEqual([
      ['ESSENTIAL', 30],
      ['PROFESSIONAL', 40],
      ['COMPLETE', 50],
    ]);
    for (const plan of MARKETING_PLANS) expect(plan.name).toBe(STORE_PLANS[plan.key].label);
    expect(MARKETING_PLANS.filter((plan) => plan.highlight).map((plan) => plan.slug)).toEqual([
      'essencial',
    ]);
  });

  it('não anuncia impressão de pedidos, que não está em nenhum plano', () => {
    const texts = [
      ...MARKETING_PLANS.flatMap((plan) => plan.features),
      ...FAQ_ITEMS.flatMap((item) => [item.question, item.answer]),
    ].join(' ');
    expect(texts).not.toMatch(/impress/i);
  });

  it('resolve o plano pelo slug da URL', () => {
    expect(findMarketingPlan('completo')?.key).toBe('COMPLETE');
    expect(findMarketingPlan('inexistente')).toBeNull();
    expect(findMarketingPlan(undefined)).toBeNull();
  });

  it('monta o link do WhatsApp comercial com a mensagem codificada', () => {
    expect(whatsappLink('Olá & tchau')).toBe(
      'https://wa.me/5579998601651?text=Ol%C3%A1%20%26%20tchau',
    );
  });

  it('reserva o slug da rota /comecar', () => {
    expect(isReservedSlug('comecar')).toBe(true);
  });
});

describe('calculadora de economia', () => {
  it('compara a comissão mensal com a mensalidade do Profissional', () => {
    const result = calculateSavings(300, 50, 15, 40);
    expect(result.monthlyCommission).toBe(2250);
    expect(result.monthlySavings).toBe(2210);
    expect(result.yearlySavings).toBe(26520);
  });

  it('mostra custos maiores que a comissão sem truncar a diferença', () => {
    expect(calculateSavings(1, 10, 15).monthlySavings).toBe(-28.5);
    expect(calculateSavings(60, 50, 15, 30, 100).monthlySavings).toBe(320);
  });
});

describe('mensagem do formulário "Quero minha loja"', () => {
  it('leva os dados do lojista, o plano e a economia simulada', () => {
    const message = buildLeadMessage(
      {
        name: ' Ana ',
        storeName: 'Burger da Ana',
        city: 'Aracaju, SE',
        segment: 'Hamburgueria',
        channels: ['Pelo WhatsApp'],
        plan: 'completo',
      },
      1800,
    );
    expect(message).toContain('Nome: Ana\n');
    expect(message).toContain('Estabelecimento: Burger da Ana');
    expect(message).toContain('Vendo hoje: Pelo WhatsApp');
    expect(message).toContain('Plano de interesse: Completo (R$');
    expect(message).toContain('1 mês grátis');
    expect(message).toMatch(/Economia estimada na calculadora: R\$\s?1\.800\/mês/);
  });

  it('omite canais e economia quando não informados', () => {
    const message = buildLeadMessage({
      name: 'Ana',
      storeName: 'Loja',
      city: 'Aracaju',
      segment: 'Outro',
      channels: [],
      plan: 'essencial',
    });
    expect(message).not.toContain('Vendo hoje');
    expect(message).not.toContain('Economia');
  });
});

describe('origem da visita (funil)', () => {
  it('lê UTMs e ignora o próprio site como referrer', () => {
    expect(
      parseAttribution(
        '?utm_source=instagram&utm_medium=bio&utm_campaign=lancamento',
        'https://pedidolocal.com.br/',
        'pedidolocal.com.br',
      ),
    ).toEqual({ utm_source: 'instagram', utm_medium: 'bio', utm_campaign: 'lancamento' });
  });

  it('usa o site de origem quando não há campanha', () => {
    expect(parseAttribution('', 'https://www.google.com/search?q=x', 'pedidolocal.com.br')).toEqual(
      { referrer: 'www.google.com' },
    );
    expect(parseAttribution('', '', 'pedidolocal.com.br')).toBeNull();
  });

  it('limpa quebras de linha e limita o tamanho dos valores', () => {
    const parsed = parseAttribution(`?utm_source=${'a'.repeat(200)}&utm_campaign=x%0Ay`, '', 'h');
    expect(parsed?.utm_source).toHaveLength(80);
    expect(parsed?.utm_campaign).toBe('x y');
  });

  it('resume a origem para a mensagem do WhatsApp', () => {
    expect(formatAttribution({ utm_source: 'instagram', utm_medium: 'bio' })).toBe(
      'instagram / bio',
    );
    expect(formatAttribution({ gclid: 'abc' })).toBe('anúncio Google');
    expect(formatAttribution({ fbclid: 'abc' })).toBe('Facebook/Instagram');
    expect(formatAttribution({ referrer: 'www.google.com' })).toBe('www.google.com');
    expect(formatAttribution(null)).toBeNull();
  });

  it('inclui a origem na mensagem do lead', () => {
    const message = buildLeadMessage(
      {
        name: 'Ana',
        storeName: 'Loja',
        city: 'Aracaju',
        segment: 'Outro',
        channels: [],
        plan: 'essencial',
      },
      null,
      'instagram / bio',
    );
    expect(message.endsWith('Como conheci: instagram / bio')).toBe(true);
  });
});
