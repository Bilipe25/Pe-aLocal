import { describe, expect, it } from 'vitest';

import {
  STORE_PLAN_MONTHLY_PRICE_CENTS,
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
  it('o período garantido vai até o maior entre teste e pagamento', () => {
    expect(subscriptionAccessEndsAt(null)).toBeNull();
    const trialEndsAt = trialEndsAtFrom(NOW);
    expect(trialEndsAt).toEqual(day(30));
    expect(subscriptionAccessEndsAt({ trialEndsAt, paidThrough: null })).toEqual(day(30));
    expect(subscriptionAccessEndsAt({ trialEndsAt, paidThrough: day(60) })).toEqual(day(60));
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
    const input = { ...open, onHoldFrom: day(1).toISOString() };
    expect(evaluateEffectiveStoreAvailability(input, NOW).acceptingOrders).toBe(true);
  });

  it('para de aceitar pedidos depois do vencimento', () => {
    const input = { ...open, onHoldFrom: day(-1).toISOString() };
    const availability = evaluateEffectiveStoreAvailability(input, NOW);
    expect(availability).toMatchObject({ acceptingOrders: false, state: 'ON_HOLD' });
    expect(availability.reason).not.toMatch(/mensalidade|pagamento/i);
  });

  it('a vitrine só recebe a pausa que já começou, nunca a data futura', () => {
    const publicInput = (onHoldFrom: string) =>
      toPublicStoreAvailabilityInput({ ...open, onHoldFrom }, NOW);
    expect(publicInput(day(2).toISOString())).not.toHaveProperty('onHoldFrom');
    const started = day(-1).toISOString();
    expect(publicInput(started)).toMatchObject({ onHoldFrom: started });
    expect(toPublicStoreAvailabilityInput(open, NOW)).not.toHaveProperty('onHoldFrom');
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
