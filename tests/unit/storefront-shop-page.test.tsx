import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthenticationError } from '@/server/errors';

const mocks = vi.hoisted(() => ({
  cookie: vi.fn(),
  requireConsumer: vi.fn(),
  loyalty: vi.fn(),
  verificationReady: vi.fn(),
  catalog: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: mocks.cookie }) }));
vi.mock('next/navigation', () => ({ notFound: vi.fn(), redirect: vi.fn() }));
vi.mock('@/server/consumer-verification/provider', () => ({
  isConsumerVerificationReady: mocks.verificationReady,
}));
vi.mock('@/server/services/consumer-auth.service', () => ({
  CONSUMER_SESSION_COOKIE: 'sessao',
  getConsumerStoreScope: async () => ({ entitlement: { consumerIdentityEnabled: true } }),
  requireConsumerForStore: mocks.requireConsumer,
}));
vi.mock('@/server/services/loyalty.service', () => ({
  getConsumerLoyaltySummaryState: mocks.loyalty,
}));
vi.mock('@/server/queries/public-coupons', () => ({ getPublicStoreCoupons: async () => [] }));
vi.mock('@/server/queries/storefront-stamp', () => ({ getStorefrontStamp: async () => '0' }));
vi.mock('@/server/queries/public-store', () => ({
  getPublicDeliveryZones: async () => [],
  getPublicStoreAvailabilityInput: async () => ({ input: schedule, generatedAt: 0 }),
  getPublicStoreSnapshotBySlug: async () => store,
  getPublicCatalog: mocks.catalog,
}));

import { GET } from '@/app/api/storefront/[storeSlug]/favorites/route';
import MorePage from '@/app/[storeSlug]/(tabs)/mais/page';
import { StorefrontMore, type StorefrontMoreProps } from '@/components/storefront/storefront-more';
import { createDefaultCustomization } from '@/features/customization/domain/defaults';

// Sábado das 11:00 às 00:00, o caso de quem fecha à meia-noite.
const schedule = {
  tenantStatus: 'ACTIVE',
  storeStatus: 'OPEN',
  isActive: true,
  isReady: true,
  timeZone: 'America/Sao_Paulo',
  openingHours: [{ dayOfWeek: 'SATURDAY', openTime: '11:00', closeTime: '00:00' }],
  scheduleExceptions: [],
};

const store = {
  id: 'loja-1',
  tenantId: 'tenant-1',
  slug: 'loja',
  name: 'Loja',
  timeZone: 'America/Sao_Paulo',
  openingHours: [],
  address: null,
  settings: null,
  customization: {
    config: createDefaultCustomization(),
    assets: { logo: null, cover: null },
    banners: [],
    primaryDomain: null,
  },
};

/** A página é a aba Loja mais o componente, sem desenho, que mantém o prazo em dia. */
async function pageProps() {
  const page = await MorePage({ params: Promise.resolve({ storeSlug: 'loja' }) });
  const children = (page.props as { children: ReactElement[] }).children;
  return children.find((child) => child.type === StorefrontMore)!.props as StorefrontMoreProps;
}

async function openPage() {
  const props = await pageProps();
  return { loyalty: await props.loyalty, account: await props.account };
}

describe('dados do cliente na aba Loja', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.verificationReady.mockReturnValue(true);
    mocks.loyalty.mockResolvedValue({
      program: null,
      paused: false,
      cycle: {
        progress: 8,
        requiredOrders: 10,
        rewardType: 'FREE_PRODUCT',
        rewardValue: null,
        percentageBasisPoints: null,
        maximumDiscountValue: null,
        freeProductNameSnapshot: 'X-Bacon',
      },
      availableRewards: 0,
      nearestExpiry: null,
    });
  });

  it('sem conta, nem consulta a fidelidade, mesmo com o aparelho lembrado', async () => {
    mocks.cookie.mockImplementation((name: string) =>
      name === 'sessao' ? undefined : { value: 'aparelho-lembrado' },
    );
    expect(await openPage()).toEqual({ loyalty: null, account: 'available' });
    expect(mocks.requireConsumer).not.toHaveBeenCalled();
    expect(mocks.loyalty).not.toHaveBeenCalled();
  });

  it('sessão inválida ou vencida vale como visitante', async () => {
    mocks.cookie.mockReturnValue({ value: 'vencida' });
    mocks.requireConsumer.mockRejectedValue(new AuthenticationError());
    expect((await openPage()).loyalty).toBeNull();
    expect(mocks.loyalty).not.toHaveBeenCalled();
  });

  it('mostra a fidelidade da identidade confirmada pelo servidor', async () => {
    mocks.cookie.mockReturnValue({ value: 'valida' });
    mocks.requireConsumer.mockResolvedValue({ consumer: { identityId: 'cliente-1' } });
    expect(await openPage()).toEqual({
      account: 'verified',
      loyalty: {
        paused: false,
        cycle: {
          progress: 8,
          requiredOrders: 10,
          rewardLabel: 'X-Bacon grátis',
          earningNote: null,
        },
        availableRewards: 0,
        nearestExpiryLabel: null,
      },
    });
    expect(mocks.loyalty).toHaveBeenCalledWith({
      tenantId: 'tenant-1',
      storeId: 'loja-1',
      consumerIdentityId: 'cliente-1',
    });
  });

  it('não oferece "Entrar" enquanto a verificação está desligada', async () => {
    mocks.cookie.mockReturnValue(undefined);
    mocks.verificationReady.mockReturnValue(false);
    expect((await openPage()).account).toBeNull();
  });
});

describe('aberta ou fechada na aba Loja', () => {
  afterEach(() => vi.useRealTimers());

  it.each([
    ['2026-12-26T22:00:00-03:00', 'Aberta agora', 'fecha à meia-noite'],
    ['2026-12-27T00:30:00-03:00', 'Fechada', expect.stringContaining('11:00')],
  ])('em %s mostra "%s"', async (instant, label, detail) => {
    vi.useFakeTimers({ now: new Date(instant), toFake: ['Date'] });
    expect((await pageProps()).status).toMatchObject({ label, detail });
  });
});

describe('fotos dos favoritos', () => {
  const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
  const get = (ids: string) =>
    GET(new Request(`https://loja.test/api?ids=${ids}`), {
      params: Promise.resolve({ storeSlug: 'loja' }),
    });

  beforeEach(() =>
    mocks.catalog.mockResolvedValue([
      {
        products: [1, 2, 3].map((n) => ({
          id: id(n),
          name: `P${n}`,
          imageUrl: null,
          imageAssetId: null,
          basePrice: 1,
        })),
      },
    ]),
  );

  it('conta só o que está no cardápio e manda duas fotos', async () => {
    const body = (await (await get([3, 9, 1, 2].map(id).join(','))).json()) as {
      count: number;
      thumbnails: unknown[];
    };
    expect(body.count).toBe(3);
    expect(body.thumbnails).toEqual([
      { id: id(3), name: 'P3', imageUrl: null, imageAssetId: null },
      { id: id(1), name: 'P1', imageUrl: null, imageAssetId: null },
    ]);
  });

  it('recusa identificador inválido', async () => {
    expect((await get('abc')).status).toBeGreaterThanOrEqual(400);
  });
});
