import { describe, expect, it } from 'vitest';
import {
  bannerStatus,
  resolveBannerPositions,
  lastOfferInstant,
  type BannerWindow,
  type Sources,
  type BannerContext,
  type OfferState,
} from '@/domain/banners/eligibility';
import { menuBannerCommand } from '@/schemas/menu-banner';

const zone = 'America/Sao_Paulo';
const now = new Date('2026-12-26T04:59:59.999Z'); // sábado, 01:59 em São Paulo
const context: BannerContext = { now, timeZone: zone, acceptingOrders: true };
const offer: OfferState = {
  kind: 'PRODUCT_FIXED_PRICE',
  isActive: true,
  archivedAt: null,
  startsOn: '2026-12-25',
  endsOnExclusive: '2026-12-26',
  weekdays: ['FRIDAY'],
  startMinute: 1080,
  endMinuteExclusive: 120,
  modalities: [],
  productPrice: { productId: 'p', fixedPrice: 1990 },
  maxUsesPerCustomer: null,
  exhausted: false,
};
const product = {
  isAvailable: true,
  isSoldOut: false,
  basePrice: 2490,
  archivedAt: null,
  category: { isActive: true, archivedAt: null },
};
const products = new Map([['p', product]]);
const sources: Sources = { products, offers: new Map([['o', offer]]), coupons: new Map() };
const banner: BannerWindow = {
  kind: 'OFFER',
  offerId: 'o',
  productId: null,
  couponId: null,
  isActive: true,
  startsAt: null,
  endsAt: new Date('2027-01-01Z'),
  archivedAt: null,
};
const status = (
  patch: Partial<BannerWindow> = {},
  ctx: Partial<BannerContext> = {},
  data: Partial<Sources> = {},
) => bannerStatus({ ...banner, ...patch }, { ...sources, ...data }, { ...context, ...ctx });

describe('Prazo e disponibilidade no servidor', () => {
  it('mantém a sexta depois de meia-noite, termina no instante exclusivo e libera a posição', () => {
    expect(status()).toMatchObject({
      visible: true,
      reserved: true,
      endsAt: new Date('2026-12-26T05:00Z'),
    });
    expect(status({}, { now: new Date('2026-12-26T05:00Z') })).toMatchObject({
      visible: false,
      reserved: false,
    });
    expect(status({}, { timeZone: 'America/Noronha' }).visible).toBe(false);
    expect(status({}, { now: new Date('2026-12-25T20:59Z') })).toMatchObject({
      visible: false,
      reserved: true,
    });
  });
  it('considera o último dia permitido, o horário e janelas de dia inteiro', () => {
    expect(
      lastOfferInstant({ ...offer, endsOnExclusive: '2026-12-28', endMinuteExclusive: 1320 }, zone),
    ).toEqual(new Date('2026-12-26T01:00Z'));
    expect(lastOfferInstant({ endsOnExclusive: '2026-12-26' }, zone)).toEqual(
      new Date('2026-12-26T03:00Z'),
    );
    expect(lastOfferInstant({}, zone)).toBeNull();
  });
  it('não publica banner desligado, arquivado, legado, futuro ou vencido', () => {
    for (const patch of [
      { isActive: false },
      { archivedAt: now },
      { kind: null },
      { startsAt: new Date('2027-01-01Z') },
      { endsAt: now },
      { endsAt: null },
    ])
      expect(status(patch).visible).toBe(false);
  });
  it('volta depois de esgotar, exceto quando desligado manualmente', () => {
    const target = { kind: 'PRODUCT' as const, offerId: null, productId: 'p' };
    const sold = { products: new Map([['p', { ...product, isSoldOut: true }]]) };
    expect(status(target, {}, sold)).toMatchObject({
      visible: false,
      reserved: true,
      reason: 'Produto esgotado',
    });
    expect(status({}, {}, sold).visible).toBe(false);
    expect(status(target).visible).toBe(true);
    expect(status({ ...target, isActive: false }).visible).toBe(false);
  });
  it('oculta produto pausado, arquivado, excluído, categoria inativa ou fora do dia', () => {
    for (const patch of [
      { isAvailable: false },
      { archivedAt: now },
      { category: { ...product.category, isActive: false } },
      { category: { ...product.category, availableWeekdays: ['MONDAY' as const] } },
    ]) {
      expect(status({}, {}, { products: new Map([['p', { ...product, ...patch }]]) }).visible).toBe(
        false,
      );
    }
    expect(status({}, {}, { products: new Map() }).visible).toBe(false);
  });
  it('oferta precisa reduzir preço, estar ativa, ser de produto e ter saldo', () => {
    for (const patch of [
      { kind: 'BOGO' },
      { exhausted: true },
      { maxUsesPerCustomer: 1 },
      { archivedAt: now },
      { isActive: false },
      { productPrice: { productId: 'p', fixedPrice: 2500 } },
    ])
      expect(status({}, {}, { offers: new Map([['o', { ...offer, ...patch }]]) }).visible).toBe(
        false,
      );
    expect(status({}, {}, { offers: new Map() }).visible).toBe(false);
  });
  it('exige modalidade confirmada quando a oferta é restrita', () => {
    const data: Partial<Sources> = {
      offers: new Map([['o', { ...offer, modalities: ['PICKUP'] }]]),
    };
    for (const modality of ['DELIVERY', 'DINE_IN', undefined] as const)
      expect(status({}, { modality }, data).visible).toBe(false);
    expect(status({}, { modality: 'PICKUP' }, data).visible).toBe(true);
  });
  it('com loja fechada mantém aviso e permite venda só com agendamento compatível', () => {
    const closed = { acceptingOrders: false };
    expect(status({}, closed).visible).toBe(false);
    expect(status({ kind: 'NOTICE', offerId: null }, closed).visible).toBe(true);
    expect(status({}, { ...closed, scheduledSlots: [now] }).visible).toBe(true);
  });
  it('cupom removido, privado, recusado ou expirado não aparece', () => {
    const target = { kind: 'COUPON' as const, couponId: 'c', offerId: null };
    expect(status(target).visible).toBe(false);
    for (const c of [
      { expiresAt: now, rejection: null },
      { expiresAt: null, rejection: 'Esgotado' },
    ])
      expect(status(target, {}, { coupons: new Map([['c', c]]) }).visible).toBe(false);
    expect(
      status(target, {}, { coupons: new Map([['c', { expiresAt: null, rejection: null }]]) })
        .visible,
    ).toBe(true);
  });
});

describe('Entrada de banners', () => {
  const input = { action: 'SAVE', endsAt: '2027-01-01T00:00:00-03:00', isActive: true };
  const target = { kind: 'NOTICE', title: 'Hoje', subtitle: 'Até 21h' };
  it.each([
    '<b>oferta</b>',
    'www.loja.com',
    'https://exemplo.com',
    'fale.me',
    'a'.repeat(61),
    '  ',
  ])('rejeita %s', (title) => {
    expect(menuBannerCommand.safeParse({ ...input, target: { ...target, title } }).success).toBe(
      false,
    );
  });
  it('recusa preço, URL, arquivo, loja e desconto no payload', () => {
    for (const key of ['price', 'assetId', 'destinationValue', 'storeId', 'discount'])
      expect(
        menuBannerCommand.safeParse({ ...input, target: { ...target, [key]: 1 } }).success,
      ).toBe(false);
    expect(menuBannerCommand.safeParse({ ...input, target }).success).toBe(true);
  });
});
it('limita a três mesmo se uma origem encerrada voltar após a troca', () => {
  const result = resolveBannerPositions([banner, banner, banner, banner], sources, context);
  expect(result.filter((b) => b.status.visible)).toHaveLength(3);
  expect(result[3].status.reason).toBe('Sem posição disponível');
});
it('uma referência excluída libera a posição, ao contrário da suspensão temporária', () => {
  expect(status({ offerId: null })).toMatchObject({ visible: false, reserved: false });
});
it('mesa fechada não permite agendamento, e categoria precisa atender um horário disponível', () => {
  const closed = { acceptingOrders: false, scheduledSlots: [new Date('2026-12-27T18:00:00Z')] };
  expect(status({}, { ...closed, modality: 'DINE_IN' }).visible).toBe(false);
  const limited = {
    ...product,
    category: { ...product.category, availableWeekdays: ['SATURDAY' as const] },
  };
  expect(status({}, closed, { products: new Map([['p', limited]]) }).visible).toBe(false);
});
