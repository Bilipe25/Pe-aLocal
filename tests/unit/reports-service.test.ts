import { beforeEach, describe, expect, it, vi } from 'vitest';

import { NO_SALES, type StoreSales } from '@/domain/reports/store-sales';
import type { StoreSchedule } from '@/features/stores/next-business-day';
import { getAdvancedReports, getPartialReports } from '@/server/services/reports.service';

const mocks = vi.hoisted(() => ({
  getReportsHourSeries: vi.fn(),
  getReportsProductTrends: vi.fn(),
  getReportsAddOns: vi.fn(),
  getReportsCombos: vi.fn(),
  getCatalogStatus: vi.fn(),
  getReportsHourDistribution: vi.fn(),
  getReportsDurations: vi.fn(),
  getReportsDurationsByHour: vi.fn(),
  getReportsModalities: vi.fn(),
  getReportsSlaCounts: vi.fn(),
}));

const salesMocks = vi.hoisted(() => ({ querySales: vi.fn(), firstOrderAt: vi.fn() }));

vi.mock('@/server/repositories/reports.repository', () => mocks);
vi.mock('@/server/repositories/store-sales.repository', () => salesMocks);
vi.mock('next/cache', () => ({
  unstable_cache: <T extends (...args: never[]) => unknown>(fn: T) => fn,
}));

const schedule: StoreSchedule = {
  timeZone: 'America/Fortaleza',
  openingHours: [],
  scheduleExceptions: [],
};
const sales = (orderCount: number, salesCents: number, more: Partial<StoreSales> = {}) => ({
  ...NO_SALES,
  orderCount,
  salesCents,
  ...more,
});
/** Primeiro os dias do período atual (0 = primeiro dia), depois o anterior inteiro. */
function mockSales(days: Array<[number, StoreSales]>, previous: StoreSales) {
  salesMocks.querySales
    .mockReset()
    .mockResolvedValueOnce(new Map(days))
    .mockResolvedValueOnce(new Map([[0, previous]]));
}

const context = {
  schedule,
  tenantId: 'tenant-a',
  storeId: 'store-a',
  timeZone: 'America/Fortaleza',
  operationalSlaEnabled: true,
};

describe('serviço agregado de relatórios V2', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSales(
      [
        [0, sales(22, 98200)],
        [1, sales(164, 743850, { cancelledCount: 7, pendingCount: 2, pendingCents: 9000 })],
      ],
      sales(160, 720000, { cancelledCount: 8 }),
    );
    salesMocks.firstOrderAt.mockReset().mockResolvedValue(new Date('2026-01-10T15:00:00.000Z'));
    mocks.getReportsAddOns.mockResolvedValue([]);
    mocks.getReportsCombos.mockResolvedValue([]);
    mocks.getCatalogStatus.mockResolvedValue([]);
    mocks.getReportsProductTrends.mockResolvedValue([
      {
        productId: 'product-a',
        name: 'X-Bacon da Casa',
        currentQuantity: 74,
        previousQuantity: 50,
        currentCents: 0,
      },
      {
        productId: 'product-b',
        name: 'Batata crocante',
        currentQuantity: 58,
        previousQuantity: 60,
        currentCents: 0,
      },
    ]);
    mocks.getReportsHourDistribution.mockResolvedValue([
      { hour: 11, orderCount: 12 },
      { hour: 19, orderCount: 42 },
      { hour: 20, orderCount: 22 },
      { hour: 21, orderCount: 10 },
    ]);
    mocks.getReportsDurations
      .mockResolvedValueOnce({
        averageAcceptanceSeconds: 132,
        acceptanceSampleSize: 168,
        averagePreparationSeconds: 1074,
        preparationSampleSize: 151,
      })
      .mockResolvedValueOnce({
        averageAcceptanceSeconds: 150,
        acceptanceSampleSize: 140,
        averagePreparationSeconds: 900,
        preparationSampleSize: 130,
      });
    mocks.getReportsDurationsByHour.mockResolvedValue([
      {
        hour: 19,
        averageAcceptanceSeconds: 140,
        acceptanceSampleSize: 20,
        averagePreparationSeconds: 1280,
        preparationSampleSize: 20,
      },
      {
        hour: 20,
        averageAcceptanceSeconds: 125,
        acceptanceSampleSize: 18,
        averagePreparationSeconds: 1180,
        preparationSampleSize: 18,
      },
    ]);
    mocks.getReportsModalities.mockResolvedValue([
      {
        modality: 'DELIVERY',
        counter: false,
        orderCount: 121,
        cancelledOrders: 5,
        salesCents: BigInt(570000),
      },
      {
        modality: 'PICKUP',
        counter: false,
        orderCount: 65,
        cancelledOrders: 2,
        salesCents: BigInt(272050),
      },
    ]);
    mocks.getReportsSlaCounts
      .mockResolvedValueOnce({ attentionOrders: 9, criticalOrders: 3 })
      .mockResolvedValueOnce({ attentionOrders: 6, criticalOrders: 2 });
  });

  it('mantém a semântica comercial e gera inteligência determinística limitada a três itens', async () => {
    const result = await getAdvancedReports(
      context,
      { preset: 'LAST_7_DAYS' },
      new Date('2026-08-18T15:34:00.000Z'),
    );

    expect(result.summary).toMatchObject({
      salesCents: 842050,
      orderCount: 186,
      averageTicketCents: 4527,
      pendingCents: 9000,
      cancelledOrders: 7,
      cancelledRatePercent: 3.6,
    });
    // Os mesmos números de antes, para a tela mostrar os dois valores.
    expect(result.summary.previous).toEqual({
      salesCents: 720000,
      orderCount: 160,
      averageTicketCents: 4500,
      cancelledOrders: 8,
    });
    expect(result.products.top[0]).toEqual({
      productId: 'product-a',
      name: 'X-Bacon da Casa',
      quantity: 74,
      salesCents: 0,
    });
    expect(result.products.movements[0]).toMatchObject({ direction: 'UP', changePercent: 48 });
    expect(result.hours.peak).toMatchObject({ label: '19h–21h', orderCount: 64 });
    expect(result.operation.bottleneck).toMatchObject({ stage: 'PREPARATION' });
    expect(result.operation.sla).toMatchObject({ attentionOrders: 9, criticalOrders: 3 });
    expect(result.insights.map((insight) => insight.id)).toEqual([
      'PREPARATION_BOTTLENECK',
      'COMMERCIAL_CHANGE',
      'PRODUCT_GROWTH',
    ]);
    expect(result.modalities[0]).toMatchObject({
      modality: 'DELIVERY',
      orderCount: 121,
      sharePercent: 65.1,
      salesCents: 570000,
      averageTicketCents: 4711,
      cancelledRatePercent: 4,
    });
    expect(result.series).toHaveLength(7);
    expect(result.series[2]).toMatchObject({ key: '2026-08-14', orderCount: 0 });
    expect(JSON.stringify(result)).not.toMatch(/customer|phone|address|notes/i);
  });

  it('Hoje mostra as horas paradas entre a primeira e a última venda, sem pular a meia-noite', async () => {
    mocks.getReportsHourSeries.mockResolvedValue([
      { key: '2026-08-18T22:00', orderCount: 2, salesCents: BigInt(5000) },
      { key: '2026-08-19T01:00', orderCount: 1, salesCents: BigInt(3000) },
    ]);
    const { series } = await getAdvancedReports(
      context,
      { preset: 'YESTERDAY' },
      new Date('2026-08-19T15:34:00.000Z'),
    );
    expect(series.map(({ label, salesCents }) => [label, salesCents])).toEqual([
      ['22h', 5000],
      ['23h', 0],
      ['00h', 0],
      ['01h', 3000],
    ]);
  });

  it('semana cortada pelo mês diz só os dias contados', async () => {
    const { series } = await getAdvancedReports(
      context,
      { preset: 'THIS_MONTH' },
      new Date('2026-08-18T15:34:00.000Z'),
    );
    expect(series.map((point) => point.label)).toEqual([
      '01/08 a 02/08',
      '03/08 a 09/08',
      '10/08 a 16/08',
      '17/08 a 18/08',
    ]);
  });

  it('loja que ainda não vendia no período anterior volta sem valor de antes', async () => {
    salesMocks.firstOrderAt.mockResolvedValue(new Date('2026-08-15T15:00:00.000Z'));
    const { summary } = await getAdvancedReports(
      context,
      { preset: 'LAST_7_DAYS' },
      new Date('2026-08-18T15:34:00.000Z'),
    );
    expect(summary.previous).toBeNull();
  });

  it('omite SLA desligado e não cria conclusões com amostra menor que cinco', async () => {
    mockSales([[0, sales(4, 12000)]], sales(2, 8000));

    const result = await getAdvancedReports(
      { ...context, operationalSlaEnabled: false },
      { preset: 'LAST_7_DAYS' },
      new Date('2026-08-18T15:34:00.000Z'),
    );

    expect(result.intelligenceState).toBe('INSUFFICIENT');
    expect(result.insights).toEqual([]);
    expect(result.operation.sla).toBeNull();
    expect(mocks.getReportsSlaCounts).not.toHaveBeenCalled();
  });

  it('filtra base pequena, reconhece produto novo e ordena altas e quedas relevantes', async () => {
    mocks.getReportsProductTrends.mockReset().mockResolvedValue([
      {
        productId: 'falling',
        name: 'Açaí 300 ml',
        currentQuantity: 5,
        previousQuantity: 10,
        currentCents: 0,
      },
      {
        productId: 'new',
        name: 'Batata G',
        currentQuantity: 5,
        previousQuantity: 0,
        currentCents: 0,
      },
      {
        productId: 'small-base',
        name: 'Porção pequena',
        currentQuantity: 2,
        previousQuantity: 1,
        currentCents: 0,
      },
    ]);

    const result = await getAdvancedReports(
      context,
      { preset: 'LAST_7_DAYS' },
      new Date('2026-08-18T15:34:00.000Z'),
    );

    expect(result.products.movements).toEqual([
      expect.objectContaining({ productId: 'falling', direction: 'DOWN', changePercent: -50 }),
      expect.objectContaining({ productId: 'new', direction: 'NEW', changePercent: null }),
    ]);
    expect(result.products.movements).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ productId: 'small-base' })]),
    );
  });

  it('mantém produtos e durações estáveis quando a mudança é apenas ruído', async () => {
    mockSales([[0, sales(100, 450000)]], sales(98, 440000));
    mocks.getReportsProductTrends.mockReset().mockResolvedValue([
      {
        productId: 'stable',
        name: 'X-Tudo',
        currentQuantity: 20,
        previousQuantity: 19,
        currentCents: 0,
      },
    ]);
    mocks.getReportsDurations.mockReset();
    mocks.getReportsDurations
      .mockResolvedValueOnce({
        averageAcceptanceSeconds: 120,
        acceptanceSampleSize: 90,
        averagePreparationSeconds: 900,
        preparationSampleSize: 80,
      })
      .mockResolvedValueOnce({
        averageAcceptanceSeconds: 120,
        acceptanceSampleSize: 85,
        averagePreparationSeconds: 900,
        preparationSampleSize: 75,
      });
    mocks.getReportsModalities.mockReset().mockResolvedValue([
      {
        modality: 'DELIVERY',
        counter: false,
        orderCount: 60,
        cancelledOrders: 2,
        salesCents: BigInt(270000),
      },
      {
        modality: 'PICKUP',
        counter: false,
        orderCount: 40,
        cancelledOrders: 1,
        salesCents: BigInt(180000),
      },
    ]);

    const result = await getAdvancedReports(
      context,
      { preset: 'LAST_7_DAYS' },
      new Date('2026-08-18T15:34:00.000Z'),
    );

    expect(result.products.movements).toEqual([]);
    expect(result.operation.acceptanceComparison.direction).toBe('STABLE');
    expect(result.operation.preparationComparison.direction).toBe('STABLE');
    expect(result.operation.bottleneck).toBeNull();
    expect(result.insights.map((insight) => insight.id)).not.toEqual(
      expect.arrayContaining(['COMMERCIAL_CHANGE', 'PRODUCT_GROWTH', 'PRODUCT_DECLINE']),
    );
  });

  it('descreve melhora no aceite sem criar gargalo artificial', async () => {
    mocks.getReportsDurations.mockReset();
    mocks.getReportsDurations
      .mockResolvedValueOnce({
        averageAcceptanceSeconds: 90,
        acceptanceSampleSize: 100,
        averagePreparationSeconds: 900,
        preparationSampleSize: 100,
      })
      .mockResolvedValueOnce({
        averageAcceptanceSeconds: 150,
        acceptanceSampleSize: 100,
        averagePreparationSeconds: 900,
        preparationSampleSize: 100,
      });

    const result = await getAdvancedReports(
      context,
      { preset: 'LAST_7_DAYS' },
      new Date('2026-08-18T15:34:00.000Z'),
    );

    expect(result.operation.acceptanceComparison).toMatchObject({
      direction: 'FASTER',
      changeSeconds: -60,
    });
    expect(result.operation.bottleneck).toBeNull();
  });

  it('resolve empate horário de forma estável e só calcula dia forte em período longo', async () => {
    mocks.getReportsHourDistribution.mockReset().mockResolvedValue([
      { hour: 18, orderCount: 10 },
      { hour: 19, orderCount: 10 },
      { hour: 20, orderCount: 10 },
    ]);

    const short = await getAdvancedReports(
      context,
      { preset: 'LAST_7_DAYS' },
      new Date('2026-08-18T15:34:00.000Z'),
    );
    expect(short.hours.peak?.label).toBe('18h–20h');
    expect(short.hours.strongestWeekday).toBeNull();

    // 30 dias a partir de segunda, 20/07: os sábados são o 6º dia de cada semana.
    const saturdays = () =>
      mockSales(
        [
          [4, sales(35, 100000)],
          ...[5, 12, 19, 26].map((day): [number, StoreSales] => [day, sales(10, 40000)]),
        ],
        sales(60, 250000),
      );
    saturdays();
    mocks.getReportsDurations
      .mockResolvedValueOnce({
        averageAcceptanceSeconds: 132,
        acceptanceSampleSize: 168,
        averagePreparationSeconds: 1074,
        preparationSampleSize: 151,
      })
      .mockResolvedValueOnce({
        averageAcceptanceSeconds: 150,
        acceptanceSampleSize: 140,
        averagePreparationSeconds: 900,
        preparationSampleSize: 130,
      });
    mocks.getReportsSlaCounts
      .mockResolvedValueOnce({ attentionOrders: 9, criticalOrders: 3 })
      .mockResolvedValueOnce({ attentionOrders: 6, criticalOrders: 2 });

    const long = await getAdvancedReports(
      context,
      { preset: 'LAST_30_DAYS' },
      new Date('2026-08-18T15:34:00.000Z'),
    );
    expect(long.hours.strongestWeekday).toMatchObject({
      weekday: 6,
      label: 'Sábado',
      orderCount: 40,
    });

    // Loja com menos de quatro semanas ainda não tem "dia mais forte".
    saturdays();
    salesMocks.firstOrderAt.mockResolvedValue(new Date('2026-07-24T15:00:00.000Z'));
    mocks.getReportsSlaCounts.mockResolvedValue({ attentionOrders: 0, criticalOrders: 0 });
    const newStore = await getPartialReports(
      context,
      { preset: 'LAST_30_DAYS' },
      { hours: true, products: true },
      new Date('2026-08-18T15:34:00.000Z'),
    );
    expect(newStore.hours.strongestWeekday).toBeNull();
    expect(newStore.summary.comparisons.sales.direction).toBe('NO_BASE');
    expect(newStore.products.movements).toEqual([]);
  });

  it('mantém a modalidade ausente como zero sem divisão inválida', async () => {
    mocks.getReportsModalities.mockReset().mockResolvedValue([
      {
        modality: 'DELIVERY',
        counter: false,
        orderCount: 186,
        cancelledOrders: 7,
        salesCents: BigInt(842050),
      },
    ]);

    const result = await getAdvancedReports(
      context,
      { preset: 'LAST_7_DAYS' },
      new Date('2026-08-18T15:34:00.000Z'),
    );

    expect(result.modalities[1]).toEqual({
      modality: 'PICKUP',
      label: 'Retirada e balcão',
      orderCount: 0,
      sharePercent: 0,
      salesCents: 0,
      averageTicketCents: 0,
      cancelledOrders: 0,
      cancelledRatePercent: 0,
    });
  });

  it('separa balcão de retirada e os canais somam o total', async () => {
    const row = (modality: string, counter: boolean, orderCount: number, salesCents: number) => ({
      modality,
      counter,
      orderCount,
      cancelledOrders: 1,
      salesCents: BigInt(salesCents),
    });
    mocks.getReportsModalities
      .mockReset()
      .mockResolvedValue([
        row('DELIVERY', false, 100, 500_000),
        row('PICKUP', false, 46, 142_050),
        row('PICKUP', true, 40, 200_000),
        row('DINE_IN', false, 0, 0),
      ]);
    const { channels, modalities, summary } = await getAdvancedReports(
      context,
      { preset: 'LAST_7_DAYS' },
      new Date('2026-08-18T15:34:00.000Z'),
    );
    // Mesa sem pedido não aparece.
    expect(channels.map(({ label, orderCount }) => [label, orderCount])).toEqual([
      ['Entrega', 100],
      ['Retirada', 46],
      ['Balcão', 40],
    ]);
    expect(channels[2]).toMatchObject({ sharePercent: 23.8, averageTicketCents: 5000 });
    expect(channels.reduce((total, item) => total + item.salesCents, 0)).toBe(summary.salesCents);
    expect(channels.reduce((total, item) => total + item.orderCount, 0)).toBe(summary.orderCount);
    // A IA segue com os três tipos de sempre.
    expect(modalities[1]).toMatchObject({
      label: 'Retirada e balcão',
      orderCount: 86,
      salesCents: 342_050,
      cancelledOrders: 2,
    });
  });

  it('envia tenant, loja e timezone para todas as agregações', async () => {
    await getAdvancedReports(
      context,
      { preset: 'LAST_7_DAYS' },
      new Date('2026-08-18T15:34:00.000Z'),
    );

    const currentScope = mocks.getReportsHourDistribution.mock.calls[0]?.[0];
    expect(currentScope).toMatchObject({
      tenantId: 'tenant-a',
      storeId: 'store-a',
      timeZone: 'America/Fortaleza',
    });
    expect(currentScope.start).toBeInstanceOf(Date);
    expect(currentScope.end).toBeInstanceOf(Date);
    for (const [scope] of salesMocks.querySales.mock.calls) {
      expect(scope).toMatchObject({ tenantId: 'tenant-a', storeId: 'store-a' });
    }
    expect(mocks.getReportsProductTrends).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: 'tenant-a', storeId: 'store-a' }),
      expect.objectContaining({ tenantId: 'tenant-a', storeId: 'store-a' }),
      1000,
    );
  });

  describe('lista de produtos', () => {
    const NOW = new Date('2026-08-18T15:34:00.000Z');
    const row = (
      productId: string,
      currentQuantity: number,
      previousQuantity: number,
      currentCents = 0,
    ) => ({ productId, name: productId, currentQuantity, previousQuantity, currentCents });

    it('a tela recebe 10 produtos com o valor; a IA e os avisos seguem com 5', async () => {
      const rows = Array.from({ length: 14 }, (_, index) =>
        row(`p-${String(index).padStart(2, '0')}`, 40 - index, 40, 1000 + index),
      );
      mocks.getReportsProductTrends.mockResolvedValue(rows);
      const full = await getAdvancedReports(context, { preset: 'LAST_7_DAYS' }, NOW);
      expect(full.products.top).toHaveLength(10);
      expect(full.products.top[1]).toMatchObject({ quantity: 39, salesCents: 1001 });

      mockSales([[0, sales(20, 1000)]], sales(20, 1000));
      const partial = await getPartialReports(
        context,
        { preset: 'LAST_7_DAYS' },
        { products: true },
        NOW,
      );
      expect(partial.products.top).toHaveLength(5);
      expect(partial.products).toMatchObject({ stopped: [], addOns: [], combos: [] });
    });

    it('parou de vender: vendia bem, zerou e continua no Catálogo', async () => {
      mocks.getReportsProductTrends.mockResolvedValue([
        row('vende', 9, 9),
        row('pausado', 0, 8),
        row('arquivado', 0, 30),
        row('a-venda', 0, 12),
        row('vendia-pouco', 0, 4),
      ]);
      mocks.getCatalogStatus.mockResolvedValue([
        { id: 'a-venda', isAvailable: true, isSoldOut: false },
        { id: 'pausado', isAvailable: false, isSoldOut: true },
      ]);
      const { products } = await getAdvancedReports(context, { preset: 'LAST_7_DAYS' }, NOW);
      expect(products.stopped).toEqual([
        { productId: 'a-venda', name: 'a-venda', previousQuantity: 12, status: 'ON_SALE' },
        { productId: 'pausado', name: 'pausado', previousQuantity: 8, status: 'PAUSED' },
      ]);
      expect(mocks.getCatalogStatus).toHaveBeenCalledWith(
        expect.objectContaining({ tenantId: 'tenant-a', storeId: 'store-a' }),
        ['arquivado', 'a-venda', 'pausado'],
      );
    });

    it('em um dia só ninguém "parou de vender"', async () => {
      mocks.getReportsProductTrends.mockResolvedValue([row('a-venda', 0, 12)]);
      const { products } = await getAdvancedReports(context, { preset: 'TODAY' }, NOW);
      expect(products.stopped).toEqual([]);
      expect(mocks.getCatalogStatus).not.toHaveBeenCalled();
    });
  });

  it('relatório parcial roda só as consultas pedidas e devolve o resto vazio', async () => {
    const result = await getPartialReports(
      context,
      { preset: 'LAST_30_DAYS' },
      { products: true },
      new Date('2026-08-18T15:34:00.000Z'),
    );

    expect(salesMocks.querySales).toHaveBeenCalledTimes(2);
    expect(mocks.getReportsProductTrends).toHaveBeenCalledTimes(1);
    for (const skipped of [
      mocks.getReportsAddOns,
      mocks.getReportsCombos,
      mocks.getCatalogStatus,
      mocks.getReportsHourSeries,
      mocks.getReportsHourDistribution,
      mocks.getReportsDurations,
      mocks.getReportsDurationsByHour,
      mocks.getReportsModalities,
      mocks.getReportsSlaCounts,
    ]) {
      expect(skipped).not.toHaveBeenCalled();
    }
    expect(result.summary.orderCount).toBe(186);
    expect(result.products.top[0]?.name).toBe('X-Bacon da Casa');
    expect(result.hours.peak).toBeNull();
    expect(result.operation.averageAcceptanceSeconds).toBeNull();
    expect(result.modalities.every((modality) => modality.orderCount === 0)).toBe(true);
  });

  it('relatório parcial sem partes extras faz só o resumo', async () => {
    await getPartialReports(context, { preset: 'TODAY' }, {}, new Date('2026-08-18T15:34:00.000Z'));
    expect(salesMocks.querySales).toHaveBeenCalledTimes(2);
    expect(mocks.getReportsProductTrends).not.toHaveBeenCalled();
    expect(mocks.getReportsDurations).not.toHaveBeenCalled();
  });
});
