import { describe, expect, it } from 'vitest';

import {
  STORE_PLAN_MONTHLY_PRICE_CENTS,
  addCalendarMonths,
  nextPaidThrough,
  resolveSubscriptionState,
  shouldWarnAboutSubscription,
  subscriptionAccessEndsAt,
  trialEndsAtFrom,
} from '@/domain/billing/subscription';
import { MARKETING_PLANS } from '@/content/marketing';
import {
  evaluateEffectiveStoreAvailability,
  toPublicStoreAvailabilityInput,
  type StoreAvailabilityInput,
} from '@/features/stores/availability';
import {
  hasPendingSignupData,
  planKeyFromMarketingSlug,
  selfSignupSchema,
} from '@/schemas/self-signup';

const NOW = new Date('2026-12-15T12:00:00.000Z');
const day = (n: number) => new Date(NOW.getTime() + n * 24 * 60 * 60 * 1000);

describe('mensalidade da loja', () => {
  it('sem assinatura a loja não é gerida nem bloqueada', () => {
    expect(resolveSubscriptionState(null, NOW)).toEqual({ kind: 'UNMANAGED' });
    expect(subscriptionAccessEndsAt(null)).toBeNull();
  });

  it('teste de 30 dias conta os dias restantes e avisa na última semana', () => {
    const trial = { trialEndsAt: trialEndsAtFrom(NOW), paidThrough: null };
    expect(resolveSubscriptionState(trial, NOW)).toMatchObject({ kind: 'TRIAL', daysLeft: 30 });
    expect(shouldWarnAboutSubscription(resolveSubscriptionState(trial, NOW))).toBe(false);
    const lastWeek = resolveSubscriptionState(trial, day(24));
    expect(lastWeek).toMatchObject({ kind: 'TRIAL', daysLeft: 6 });
    expect(shouldWarnAboutSubscription(lastWeek)).toBe(true);
  });

  it('vence quando teste e período pago acabaram', () => {
    const state = resolveSubscriptionState({ trialEndsAt: day(-1), paidThrough: null }, NOW);
    expect(state).toEqual({ kind: 'EXPIRED', endedAt: day(-1) });
    expect(shouldWarnAboutSubscription(state)).toBe(true);
  });

  it('pagar durante o teste não come o mês grátis', () => {
    const trial = { trialEndsAt: day(10), paidThrough: null };
    const paid = nextPaidThrough(trial, NOW);
    expect(paid.toISOString()).toBe(addCalendarMonths(day(10), 1).toISOString());
    expect(resolveSubscriptionState({ ...trial, paidThrough: paid }, NOW)).toMatchObject({
      kind: 'ACTIVE',
    });
  });

  it('pagamento atrasado conta a partir de hoje', () => {
    const paid = nextPaidThrough({ trialEndsAt: day(-20), paidThrough: null }, NOW, 3);
    expect(paid.toISOString()).toBe('2027-03-15T12:00:00.000Z');
  });

  it('soma meses sem pular o fim do mês curto', () => {
    expect(addCalendarMonths(new Date('2027-01-31T10:00:00Z'), 1).toISOString()).toBe(
      '2027-02-28T10:00:00.000Z',
    );
  });

  it('preços batem com a página de vendas', () => {
    const byKey = {
      essencial: STORE_PLAN_MONTHLY_PRICE_CENTS.ESSENTIAL,
      profissional: STORE_PLAN_MONTHLY_PRICE_CENTS.PROFESSIONAL,
      completo: STORE_PLAN_MONTHLY_PRICE_CENTS.COMPLETE,
    };
    for (const plan of MARKETING_PLANS) {
      expect(byKey[plan.slug as keyof typeof byKey]).toBe(plan.monthlyPrice * 100);
    }
  });
});

describe('bloqueio suave na disponibilidade', () => {
  const open: StoreAvailabilityInput = {
    tenantStatus: 'ACTIVE',
    storeStatus: 'OPEN',
    isActive: true,
    isReady: true,
    timeZone: 'America/Sao_Paulo',
    openingHours: [
      'SUNDAY',
      'MONDAY',
      'TUESDAY',
      'WEDNESDAY',
      'THURSDAY',
      'FRIDAY',
      'SATURDAY',
    ].map((dayOfWeek) => ({ dayOfWeek, openTime: '00:00', closeTime: '23:59' })),
    scheduleExceptions: [],
  };

  it('continua aberta antes do vencimento', () => {
    const input = { ...open, billingLockedAt: day(1).toISOString() };
    expect(evaluateEffectiveStoreAvailability(input, NOW).acceptingOrders).toBe(true);
  });

  it('para de aceitar pedidos depois do vencimento', () => {
    const input = { ...open, billingLockedAt: day(-1).toISOString() };
    const availability = evaluateEffectiveStoreAvailability(input, NOW);
    expect(availability).toMatchObject({ acceptingOrders: false, state: 'BILLING_LOCKED' });
    expect(availability.reason).not.toMatch(/mensalidade|pagamento/i);
  });

  it('leva o vencimento para a vitrine em cache', () => {
    const lockedAt = day(2).toISOString();
    expect(
      toPublicStoreAvailabilityInput({ ...open, billingLockedAt: lockedAt }, NOW),
    ).toMatchObject({ billingLockedAt: lockedAt });
    expect(toPublicStoreAvailabilityInput(open, NOW)).not.toHaveProperty('billingLockedAt');
  });
});

describe('cadastro pelo site', () => {
  const valid = {
    name: 'Ana Souza',
    email: ' Ana@Exemplo.com ',
    password: 'senha-forte-1',
    storeName: 'Burger da Ana',
    phone: '(79) 99860-1651',
    plan: 'PROFESSIONAL',
  };

  it('normaliza e-mail e WhatsApp', () => {
    const parsed = selfSignupSchema.parse(valid);
    expect(parsed.email).toBe('ana@exemplo.com');
    expect(parsed.phone).toBe('5579998601651');
  });

  it('recusa senha curta e telefone sem DDD', () => {
    const result = selfSignupSchema.safeParse({ ...valid, password: '123', phone: '99860-1651' });
    expect(result.success).toBe(false);
    const fields = result.error?.issues.map((issue) => issue.path[0]);
    expect(fields).toEqual(expect.arrayContaining(['password', 'phone']));
  });

  it('converte o plano da URL e cai no Essencial por padrão', () => {
    expect(planKeyFromMarketingSlug('completo')).toBe('COMPLETE');
    expect(planKeyFromMarketingSlug('essencial')).toBe('ESSENTIAL');
    expect(planKeyFromMarketingSlug('qualquer')).toBe('ESSENTIAL');
    expect(planKeyFromMarketingSlug(null)).toBe('ESSENTIAL');
  });

  it('reconhece contas com cadastro pendente', () => {
    expect(hasPendingSignupData({ id: 'u', user_metadata: { pedidolocal_signup: {} } })).toBe(true);
    expect(hasPendingSignupData({ id: 'u', user_metadata: { name: 'x' } })).toBe(false);
  });
});
