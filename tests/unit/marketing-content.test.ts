import { describe, expect, it } from 'vitest';

import { buildLeadMessage } from '@/components/marketing/lead-form';
import { calculateSavings } from '@/components/marketing/savings-calculator';
import {
  DEFAULT_PLAN_SLUG,
  faqItems,
  findMarketingPlan,
  marketingPlans,
  trialLabel,
  whatsappLink,
} from '@/content/marketing';
import { MARKETING_SEGMENTS } from '@/content/segments';
import { DEFAULT_SITE_OFFER, formatPlanPrice } from '@/domain/billing/site-offer';
import { STORE_PLANS } from '@/domain/entitlements/plans';
import { formatAttribution, parseAttribution } from '@/lib/marketing/analytics';
import { isReservedSlug } from '@/lib/reserved-slugs';

const prices = { ESSENTIAL: 3490, PROFESSIONAL: 5000, COMPLETE: 7990 };

describe('conteúdo da página de vendas', () => {
  it('publica os três planos com os preços das Configurações e os nomes do domínio', () => {
    const plans = marketingPlans(prices);
    expect(plans.map((plan) => [plan.key, plan.monthlyPriceCents])).toEqual([
      ['ESSENTIAL', 3490],
      ['PROFESSIONAL', 5000],
      ['COMPLETE', 7990],
    ]);
    expect(plans.map((plan) => formatPlanPrice(plan.monthlyPriceCents))).toEqual([
      'R$ 34,90',
      'R$ 50',
      'R$ 79,90',
    ]);
    for (const plan of plans) expect(plan.name).toBe(STORE_PLANS[plan.key].label);
    expect(plans.filter((plan) => plan.highlight).map((plan) => plan.slug)).toEqual(['essencial']);
  });

  it('o prazo do teste vem das Configurações, sem prazo ou preço fixo nos textos', () => {
    expect(trialLabel({ trialDays: 15 })).toBe('15 dias grátis');
    expect(trialLabel({ trialDays: 1 })).toBe('1 dia grátis');
    expect(
      faqItems(15)
        .map((item) => item.answer)
        .join(' '),
    ).toContain('por 15 dias sem pagar');
    const fixed = [
      ...marketingPlans(prices).flatMap((plan) => [plan.audience, ...plan.features]),
      ...faqItems(15).flatMap((item) => [item.question, item.answer]),
      ...MARKETING_SEGMENTS.flatMap((segment) => [
        segment.title,
        segment.description,
        segment.intro,
        ...segment.faq.flatMap((item) => [item.question, item.answer]),
      ]),
    ].join(' ');
    expect(fixed).not.toMatch(/30 dias|m[eê]s gr[aá]tis|R\$/i);
    expect(MARKETING_SEGMENTS.every((segment) => segment.description.includes('{teste}'))).toBe(
      true,
    );
  });

  it('não anuncia impressão de pedidos, que não está em nenhum plano', () => {
    const texts = [
      ...marketingPlans(prices).flatMap((plan) => plan.features),
      ...faqItems(30).flatMap((item) => [item.question, item.answer]),
    ].join(' ');
    expect(texts).not.toMatch(/impress/i);
  });

  it('resolve o plano pelo slug da URL', () => {
    expect(findMarketingPlan('completo', prices)).toMatchObject({
      key: 'COMPLETE',
      monthlyPriceCents: 7990,
    });
    expect(findMarketingPlan('inexistente', prices).slug).toBe(DEFAULT_PLAN_SLUG);
    expect(findMarketingPlan(undefined, prices).slug).toBe(DEFAULT_PLAN_SLUG);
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
    expect(calculateSavings(1, 10, 15, 30).monthlySavings).toBe(-28.5);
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
      null,
      { ...DEFAULT_SITE_OFFER, trialDays: 15, prices },
    );
    expect(message).toContain('Nome: Ana\n');
    expect(message).toContain('Estabelecimento: Burger da Ana');
    expect(message).toContain('Vendo hoje: Pelo WhatsApp');
    expect(message).toContain('Plano de interesse: Completo (R$ 79,90/mês)');
    expect(message).toContain('15 dias grátis');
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
