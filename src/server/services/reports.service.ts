import 'server-only';

import { unstable_cache } from 'next/cache';

import {
  ADVANCED_REPORT_THRESHOLDS,
  buildAdvancedReportInsights,
} from '@/domain/reports/advanced-report-insights';
import { weekdayIndex } from '@/domain/ai/forecast';
import {
  addLocalDays,
  resolveReportPeriod,
  type ResolvedReportPeriod,
} from '@/domain/reports/report-period';
import { averageSaleCents } from '@/domain/reports/store-sales';
import { businessDate, type StoreSchedule } from '@/features/stores/next-business-day';
import * as reportsRepo from '@/server/repositories/reports.repository';
import { getComparedSales, type DailySales } from '@/server/services/store-sales.service';
import type {
  AdvancedReportsDTO,
  ReportDurationComparison,
  ReportMetricComparison,
  ReportSeriesGranularity,
  ReportsPeriodInput,
} from '@/types/reports';

export interface ReportsServiceContext {
  tenantId: string;
  storeId: string;
  /** Horários da loja: definem onde cada dia começa e termina. */
  schedule: StoreSchedule;
  timeZone: string;
  operationalSlaEnabled: boolean;
}

function safeNumber(value: bigint | number): number {
  const parsed = typeof value === 'bigint' ? Number(value) : value;
  if (!Number.isSafeInteger(parsed)) {
    throw new RangeError('Um valor agregado dos relatórios excedeu o limite seguro.');
  }
  return parsed;
}

function roundOne(value: number) {
  return Math.round(value * 10) / 10;
}

function percentageChange(current: number, previous: number) {
  if (previous === 0) return null;
  return roundOne(((current - previous) / previous) * 100);
}

const NO_BASE: ReportMetricComparison = {
  direction: 'NO_BASE',
  changePercent: null,
  label: 'Sem base anterior',
};

function comparison(current: number, previous: number): ReportMetricComparison {
  const changePercent = percentageChange(current, previous);
  if (changePercent === null) {
    return { ...NO_BASE };
  }
  if (Math.abs(changePercent) < 0.1) {
    return { direction: 'STABLE', changePercent: 0, label: 'Sem mudança relevante' };
  }
  return {
    direction: changePercent > 0 ? 'UP' : 'DOWN',
    changePercent,
    label: `${Math.abs(changePercent).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}% ${changePercent > 0 ? 'acima' : 'abaixo'} do período anterior`,
  };
}

function formatDurationCompact(seconds: number) {
  const rounded = Math.round(Math.abs(seconds));
  const hours = Math.floor(rounded / 3600);
  const minutes = Math.floor(rounded / 60);
  const remaining = rounded % 60;
  if (hours > 0) {
    const minutesWithinHour = minutes % 60;
    return `${hours} h ${String(minutesWithinHour).padStart(2, '0')} min`;
  }
  if (minutes === 0) return `${remaining} s`;
  if (remaining === 0) return `${minutes} min`;
  return `${minutes} min ${String(remaining).padStart(2, '0')} s`;
}

function durationComparison(
  current: number | null,
  currentSample: number,
  previous: number | null,
  previousSample: number,
  minimumChangeSeconds: number,
): ReportDurationComparison {
  if (
    current === null ||
    previous === null ||
    currentSample < ADVANCED_REPORT_THRESHOLDS.minimumInsightOrders ||
    previousSample < ADVANCED_REPORT_THRESHOLDS.minimumInsightOrders
  ) {
    return {
      direction: 'NO_BASE',
      changeSeconds: null,
      changePercent: null,
      label: 'Sem base comparável',
    };
  }
  const changeSeconds = Math.round(current - previous);
  const changePercent = percentageChange(current, previous);
  if (
    Math.abs(changeSeconds) < minimumChangeSeconds ||
    Math.abs(changePercent ?? 0) < ADVANCED_REPORT_THRESHOLDS.minimumOperationalChangePercent
  ) {
    return {
      direction: 'STABLE',
      changeSeconds,
      changePercent,
      label: 'Sem mudança relevante',
    };
  }
  const slower = changeSeconds > 0;
  return {
    direction: slower ? 'SLOWER' : 'FASTER',
    changeSeconds,
    changePercent,
    label: `${formatDurationCompact(changeSeconds)} ${slower ? 'mais lento' : 'mais rápido'}`,
  };
}

function localDateLabel(localDate: string, options: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat('pt-BR', { ...options, timeZone: 'UTC' })
    .format(new Date(`${localDate}T12:00:00.000Z`))
    .replace('.', '');
}

function seriesLabels(
  key: string,
  { granularity, durationDays, startLocalDate, endLocalDate }: ResolvedReportPeriod,
) {
  if (granularity === 'HOUR') {
    const hour = Number(key.slice(11, 13));
    return {
      label: `${String(hour).padStart(2, '0')}h`,
      fullLabel: `${String(hour).padStart(2, '0')}h–${String((hour + 1) % 24).padStart(2, '0')}h`,
    };
  }
  if (granularity === 'DAY' && durationDays <= 7) {
    return {
      label: localDateLabel(key, { weekday: 'short' }),
      fullLabel: localDateLabel(key, { weekday: 'long', day: '2-digit', month: 'long' }),
    };
  }
  if (granularity === 'WEEK') {
    // A primeira e a última semana podem começar ou acabar no meio: o rótulo diz os dias contados.
    const weekEnd = addLocalDays(key, 6);
    const from = key < startLocalDate ? startLocalDate : key;
    const to = weekEnd > endLocalDate ? endLocalDate : weekEnd;
    const short = (date: string) => localDateLabel(date, { day: '2-digit', month: '2-digit' });
    const label = from === to ? short(from) : `${short(from)} a ${short(to)}`;
    return { label, fullLabel: label };
  }
  return {
    label: localDateLabel(key, { day: '2-digit', month: 'short' }),
    fullLabel: localDateLabel(key, { day: '2-digit', month: 'long', year: 'numeric' }),
  };
}

type SeriesPoint = { key: string; orderCount: number; salesCents: number };

/** Da primeira à última hora com venda, sem pular as horas paradas. */
function hourlySeries(rows: readonly SeriesPoint[]) {
  const first = rows[0];
  const last = rows.at(-1);
  if (!first || !last) return [];
  const byKey = new Map(rows.map((row) => [row.key, row]));
  const points: SeriesPoint[] = [];
  const end = Date.parse(`${last.key}Z`);
  for (let time = Date.parse(`${first.key}Z`); time <= end; time += 3_600_000) {
    const key = new Date(time).toISOString().slice(0, 16);
    points.push(byKey.get(key) ?? { key, orderCount: 0, salesCents: 0 });
  }
  return points;
}

/** Dia a dia ou por semana (começando na segunda), sempre com os dias sem venda. */
function dailySeries(days: readonly DailySales[], granularity: ReportSeriesGranularity) {
  const points = new Map<string, SeriesPoint>();
  for (const day of days) {
    const key =
      granularity === 'WEEK'
        ? addLocalDays(day.localDate, -((weekdayIndex(day.localDate) + 6) % 7))
        : day.localDate;
    const point = points.get(key) ?? { key, orderCount: 0, salesCents: 0 };
    point.orderCount += day.orderCount;
    point.salesCents += day.salesCents;
    points.set(key, point);
  }
  return [...points.values()];
}

function hourWindowLabel(startHour: number) {
  return `${String(startHour).padStart(2, '0')}h–${String(startHour + 2).padStart(2, '0')}h`;
}

function buildHourPatterns(
  rows: reportsRepo.HourDistributionRow[],
  orderCount: number,
  durationDays: number,
): AdvancedReportsDTO['hours'] {
  if (orderCount < ADVANCED_REPORT_THRESHOLDS.minimumHourlyWindowOrders) {
    return { peak: null, quiet: null, strongestWeekday: null };
  }
  const counts = Array.from({ length: 24 }, () => 0);
  for (const row of rows) counts[row.hour] = row.orderCount;
  const activeHours = rows.filter((row) => row.orderCount > 0).map((row) => row.hour);
  if (activeHours.length === 0) return { peak: null, quiet: null, strongestWeekday: null };
  const firstActive = Math.min(...activeHours);
  const lastActive = Math.max(...activeHours);
  const windows = Array.from({ length: 23 }, (_, startHour) => ({
    startHour,
    endHour: startHour + 2,
    orderCount: counts[startHour] + counts[startHour + 1],
  })).filter(
    (window) =>
      window.startHour >= firstActive && window.startHour < lastActive && window.orderCount > 0,
  );
  const peakWindow = [...windows].sort(
    (left, right) => right.orderCount - left.orderCount || left.startHour - right.startHour,
  )[0];
  const quietWindow =
    durationDays >= 7
      ? [...windows].sort(
          (left, right) => left.orderCount - right.orderCount || left.startHour - right.startHour,
        )[0]
      : undefined;
  const mapWindow = (window: (typeof windows)[number] | undefined) =>
    window
      ? {
          ...window,
          label: hourWindowLabel(window.startHour),
          sharePercent: roundOne((window.orderCount / orderCount) * 100),
        }
      : null;
  return { peak: mapWindow(peakWindow), quiet: mapWindow(quietWindow), strongestWeekday: null };
}

const WEEKDAY_LABELS = [
  'Domingo',
  'Segunda-feira',
  'Terça-feira',
  'Quarta-feira',
  'Quinta-feira',
  'Sexta-feira',
  'Sábado',
] as const;

function strongestWeekday(
  days: readonly DailySales[],
  totalOrders: number,
  firstDate: string | null,
): AdvancedReportsDTO['hours']['strongestWeekday'] {
  // Só depois de quatro semanas de loja vendendo: antes disso, um dia bom vira "padrão".
  const covered = days.filter((day) => firstDate !== null && day.localDate >= firstDate).length;
  if (covered < 28 || totalOrders < ADVANCED_REPORT_THRESHOLDS.minimumInsightOrders) return null;
  const counts = WEEKDAY_LABELS.map(() => 0);
  for (const day of days) counts[weekdayIndex(day.localDate)]! += day.orderCount;
  const orderCount = Math.max(...counts);
  const weekday = counts.indexOf(orderCount);
  return {
    weekday,
    label: WEEKDAY_LABELS[weekday]!,
    orderCount,
    sharePercent: roundOne((orderCount / totalOrders) * 100),
  };
}

/** Quantos produtos entram na comparação que alimenta as dicas, a IA e os avisos. */
const TREND_PRODUCTS = 25;
/** Só a tela lê todos os produtos vendidos: ela mostra 10 e procura os que pararam. */
const ALL_PRODUCTS = 1000;
const LISTED_PRODUCTS = 10;
const LISTED_EXTRAS = 5;
/** Em um dia só, não vender é comum: não quer dizer que o produto parou. */
const MINIMUM_DAYS_TO_STOP = 7;

function namedSales(rows: reportsRepo.NamedSalesRow[]) {
  return rows.map((row) => ({ ...row, salesCents: safeNumber(row.salesCents) }));
}

async function findStoppedProducts(
  context: ReportsServiceContext,
  rows: reportsRepo.ProductTrendRow[],
): Promise<AdvancedReportsDTO['products']['stopped']> {
  const candidates = rows
    .filter(
      (row) =>
        row.currentQuantity === 0 &&
        row.previousQuantity >= ADVANCED_REPORT_THRESHOLDS.minimumProductReferenceQuantity,
    )
    .sort((left, right) => right.previousQuantity - left.previousQuantity);
  if (candidates.length === 0) return [];
  const catalog = new Map(
    (
      await reportsRepo.getCatalogStatus(
        context,
        candidates.map((row) => row.productId),
      )
    ).map((product) => [product.id, product]),
  );
  return candidates
    .flatMap((row) => {
      const product = catalog.get(row.productId);
      if (!product) return [];
      const status: AdvancedReportsDTO['products']['stopped'][number]['status'] =
        !product.isAvailable ? 'PAUSED' : product.isSoldOut ? 'SOLD_OUT' : 'ON_SALE';
      return [
        {
          productId: row.productId,
          name: row.name,
          previousQuantity: row.previousQuantity,
          status,
        },
      ];
    })
    .slice(0, LISTED_EXTRAS);
}

const CHANNELS = [
  { channel: 'DELIVERY', label: 'Entrega', modality: 'DELIVERY', counter: false },
  { channel: 'PICKUP', label: 'Retirada', modality: 'PICKUP', counter: false },
  { channel: 'COUNTER', label: 'Balcão', modality: 'PICKUP', counter: true },
  { channel: 'TABLE', label: 'Mesa', modality: 'DINE_IN', counter: false },
] as const;

function buildChannels(rows: reportsRepo.ModalityRow[]): AdvancedReportsDTO['channels'] {
  const totalCents = rows.reduce((total, row) => total + safeNumber(row.salesCents), 0);
  return CHANNELS.flatMap(({ channel, label, modality, counter }) => {
    const row = rows.find((item) => item.modality === modality && item.counter === counter);
    if (!row || row.orderCount === 0) return [];
    const salesCents = safeNumber(row.salesCents);
    return [
      {
        channel,
        label,
        orderCount: row.orderCount,
        salesCents,
        sharePercent: totalCents > 0 ? roundOne((salesCents / totalCents) * 100) : 0,
        averageTicketCents: Math.round(salesCents / row.orderCount),
      },
    ];
  });
}

function buildProductViews(
  allRows: reportsRepo.ProductTrendRow[],
  hasBase: boolean,
  listed: number,
): Pick<AdvancedReportsDTO['products'], 'top' | 'movements'> {
  const top = allRows
    .filter((row) => row.currentQuantity > 0)
    .sort(
      (left, right) =>
        right.currentQuantity - left.currentQuantity ||
        left.productId.localeCompare(right.productId),
    )
    .slice(0, listed)
    .map((row) => ({
      productId: row.productId,
      name: row.name,
      quantity: row.currentQuantity,
      salesCents: safeNumber(row.currentCents),
    }));

  // Sem período anterior, todo produto pareceria novo.
  const movements = (hasBase ? allRows.slice(0, TREND_PRODUCTS) : [])
    .flatMap<AdvancedReportsDTO['products']['movements'][number]>((row) => {
      if (
        row.previousQuantity === 0 &&
        row.currentQuantity >= ADVANCED_REPORT_THRESHOLDS.minimumProductReferenceQuantity
      ) {
        return [
          {
            productId: row.productId,
            name: row.name,
            currentQuantity: row.currentQuantity,
            previousQuantity: 0,
            direction: 'NEW',
            changePercent: null,
            label: 'Não vendia antes',
          },
        ];
      }
      if (row.previousQuantity === 0) return [];
      const absoluteChange = row.currentQuantity - row.previousQuantity;
      const changePercent = percentageChange(row.currentQuantity, row.previousQuantity);
      if (
        Math.abs(absoluteChange) < ADVANCED_REPORT_THRESHOLDS.minimumProductAbsoluteChange ||
        Math.abs(changePercent ?? 0) < ADVANCED_REPORT_THRESHOLDS.minimumProductChangePercent ||
        Math.max(row.currentQuantity, row.previousQuantity) <
          ADVANCED_REPORT_THRESHOLDS.minimumProductReferenceQuantity
      ) {
        return [];
      }
      const direction = absoluteChange > 0 ? 'UP' : 'DOWN';
      return [
        {
          productId: row.productId,
          name: row.name,
          currentQuantity: row.currentQuantity,
          previousQuantity: row.previousQuantity,
          direction,
          changePercent,
          label: `${direction === 'UP' ? '+' : '−'}${Math.abs(changePercent ?? 0).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`,
        },
      ];
    })
    .sort((left, right) => {
      if (left.direction === 'NEW' && right.direction !== 'NEW') return 1;
      if (right.direction === 'NEW' && left.direction !== 'NEW') return -1;
      return (
        Math.abs(right.changePercent ?? 0) - Math.abs(left.changePercent ?? 0) ||
        right.currentQuantity - left.currentQuantity ||
        left.productId.localeCompare(right.productId)
      );
    })
    .slice(0, 4);

  return { top, movements };
}

function buildPeakDurationWindow(
  rows: reportsRepo.HourDurationRow[],
  stage: 'ACCEPTANCE' | 'PREPARATION',
  overallAverage: number,
) {
  const windows = Array.from({ length: 23 }, (_, startHour) => {
    const members = rows.filter((row) => row.hour === startHour || row.hour === startHour + 1);
    const sampleSize = members.reduce(
      (sum, row) =>
        sum + (stage === 'PREPARATION' ? row.preparationSampleSize : row.acceptanceSampleSize),
      0,
    );
    const weightedTotal = members.reduce((sum, row) => {
      const average =
        stage === 'PREPARATION' ? row.averagePreparationSeconds : row.averageAcceptanceSeconds;
      const sample = stage === 'PREPARATION' ? row.preparationSampleSize : row.acceptanceSampleSize;
      return sum + (average ?? 0) * sample;
    }, 0);
    return {
      startHour,
      averageSeconds: sampleSize > 0 ? weightedTotal / sampleSize : 0,
      sampleSize,
    };
  }).filter(
    (window) =>
      window.sampleSize >= ADVANCED_REPORT_THRESHOLDS.minimumHourlyWindowOrders &&
      window.averageSeconds > overallAverage,
  );
  const highest = [...windows].sort(
    (left, right) => right.averageSeconds - left.averageSeconds || left.startHour - right.startHour,
  )[0];
  if (!highest) return null;
  return {
    label: hourWindowLabel(highest.startHour),
    averageSeconds: Math.round(highest.averageSeconds),
    sampleSize: highest.sampleSize,
  };
}

function buildBottleneck(
  current: reportsRepo.DurationRow,
  previous: reportsRepo.DurationRow,
  hourly: reportsRepo.HourDurationRow[],
  acceptance: ReportDurationComparison,
  preparation: ReportDurationComparison,
): AdvancedReportsDTO['operation']['bottleneck'] {
  const candidates: Array<{
    stage: 'ACCEPTANCE' | 'PREPARATION';
    currentAverage: number | null;
    previousAverage: number | null;
    comparison: ReportDurationComparison;
    minimum: number;
  }> = [
    {
      stage: 'PREPARATION',
      currentAverage: current.averagePreparationSeconds,
      previousAverage: previous.averagePreparationSeconds,
      comparison: preparation,
      minimum: ADVANCED_REPORT_THRESHOLDS.minimumPreparationChangeSeconds,
    },
    {
      stage: 'ACCEPTANCE',
      currentAverage: current.averageAcceptanceSeconds,
      previousAverage: previous.averageAcceptanceSeconds,
      comparison: acceptance,
      minimum: ADVANCED_REPORT_THRESHOLDS.minimumAcceptanceChangeSeconds,
    },
  ];
  const selected = candidates
    .filter(
      (candidate) =>
        candidate.comparison.direction === 'SLOWER' &&
        candidate.currentAverage !== null &&
        candidate.previousAverage !== null &&
        candidate.comparison.changeSeconds !== null,
    )
    .sort(
      (left, right) =>
        Math.abs((right.comparison.changeSeconds ?? 0) / right.minimum) -
        Math.abs((left.comparison.changeSeconds ?? 0) / left.minimum),
    )[0];
  if (
    !selected ||
    selected.currentAverage === null ||
    selected.previousAverage === null ||
    selected.comparison.changeSeconds === null
  ) {
    return null;
  }
  const stageLabel = selected.stage === 'PREPARATION' ? 'preparo' : 'aceite';
  const peakWindow = buildPeakDurationWindow(hourly, selected.stage, selected.currentAverage);
  return {
    stage: selected.stage,
    title: `O principal aumento aconteceu no ${stageLabel}.`,
    description: peakWindow
      ? `Entre ${peakWindow.label}, a média chegou a ${formatDurationCompact(peakWindow.averageSeconds)}.`
      : `A média ficou ${formatDurationCompact(selected.comparison.changeSeconds)} mais lenta que no período anterior.`,
    currentAverageSeconds: Math.round(selected.currentAverage),
    previousAverageSeconds: Math.round(selected.previousAverage),
    changeSeconds: selected.comparison.changeSeconds,
    peakWindow,
  };
}

const REPORTS_CACHE_SECONDS = 120;

/**
 * Relatórios fazem ~12 agregações. Guardamos o resultado por até 2 minutos
 * por loja e período (o "agora" é arredondado ao minuto para a chave
 * repetir), então abrir a página várias vezes não refaz tudo no banco.
 */
export async function getAdvancedReports(
  context: ReportsServiceContext,
  input: ReportsPeriodInput,
  now: Date = new Date(),
): Promise<AdvancedReportsDTO> {
  const minute = new Date(Math.floor(now.getTime() / 60_000) * 60_000);
  return unstable_cache(
    () => computeAdvancedReports(context, input, minute),
    [
      'advanced-reports-v5',
      context.tenantId,
      context.storeId,
      JSON.stringify(context.schedule),
      String(context.operationalSlaEnabled),
      JSON.stringify(input),
      minute.toISOString(),
    ],
    { revalidate: REPORTS_CACHE_SECONDS, tags: [`reports:${context.storeId}`] },
  )();
}

/**
 * Partes do relatório que podem ser puladas. A tela de Relatórios calcula
 * tudo; a ficha do assistente de IA pede só o que usa (menos consultas e
 * menos memória no Worker).
 */
export interface ReportSections {
  series: boolean;
  products: boolean;
  rankCurrentProducts?: boolean;
  /** Lista de 10 produtos, os que pararam, adicionais e combos: só a tela usa. */
  productDetails: boolean;
  hours: boolean;
  operation: boolean;
  modalities: boolean;
  sla: boolean;
}

const ALL_SECTIONS: ReportSections = {
  series: true,
  products: true,
  productDetails: true,
  hours: true,
  operation: true,
  modalities: true,
  sla: true,
};

const EMPTY_DURATIONS: reportsRepo.DurationRow = {
  averageAcceptanceSeconds: null,
  acceptanceSampleSize: 0,
  averagePreparationSeconds: null,
  preparationSampleSize: 0,
};

/**
 * Relatório só com as partes pedidas, sem o cache de 2 minutos (quem chama já
 * guarda o resultado). As partes puladas voltam vazias.
 */
export function getPartialReports(
  context: ReportsServiceContext,
  input: ReportsPeriodInput,
  sections: Partial<ReportSections>,
  now: Date = new Date(),
): Promise<AdvancedReportsDTO> {
  const only: ReportSections = {
    series: false,
    products: false,
    productDetails: false,
    hours: false,
    operation: false,
    modalities: false,
    sla: false,
    ...sections,
  };
  return computeAdvancedReports(context, input, now, only);
}

async function computeAdvancedReports(
  context: ReportsServiceContext,
  input: ReportsPeriodInput,
  now: Date,
  sections: ReportSections = ALL_SECTIONS,
): Promise<AdvancedReportsDTO> {
  const period = resolveReportPeriod(input, context.schedule, now);
  const currentScope: reportsRepo.ReportsQueryScope = {
    tenantId: context.tenantId,
    storeId: context.storeId,
    timeZone: context.timeZone,
    ...period.current,
  };
  const previousScope: reportsRepo.ReportsQueryScope = {
    tenantId: context.tenantId,
    storeId: context.storeId,
    timeZone: context.timeZone,
    ...period.previous,
  };

  const [
    { days, current, previous, hasBase, firstOrder },
    hourSeries,
    productRows,
    addOnRows,
    comboRows,
    hourRows,
    currentDurations,
    previousDurations,
    durationHourRows,
    modalityRows,
    currentSla,
    previousSla,
  ] = await Promise.all([
    getComparedSales(context, context.schedule, period),
    sections.series && period.granularity === 'HOUR'
      ? reportsRepo.getReportsHourSeries(currentScope)
      : Promise.resolve([]),
    sections.products
      ? sections.rankCurrentProducts
        ? reportsRepo.getReportsProductTrends(currentScope, previousScope, TREND_PRODUCTS, 'mais')
        : reportsRepo.getReportsProductTrends(
            currentScope,
            previousScope,
            sections.productDetails ? ALL_PRODUCTS : TREND_PRODUCTS,
          )
      : Promise.resolve([]),
    sections.productDetails
      ? reportsRepo.getReportsAddOns(currentScope, LISTED_EXTRAS)
      : Promise.resolve([]),
    sections.productDetails
      ? reportsRepo.getReportsCombos(currentScope, LISTED_EXTRAS)
      : Promise.resolve([]),
    sections.hours ? reportsRepo.getReportsHourDistribution(currentScope) : Promise.resolve([]),
    sections.operation
      ? reportsRepo.getReportsDurations(currentScope)
      : Promise.resolve(EMPTY_DURATIONS),
    sections.operation
      ? reportsRepo.getReportsDurations(previousScope)
      : Promise.resolve(EMPTY_DURATIONS),
    sections.operation ? reportsRepo.getReportsDurationsByHour(currentScope) : Promise.resolve([]),
    sections.modalities ? reportsRepo.getReportsModalities(currentScope) : Promise.resolve([]),
    sections.sla && context.operationalSlaEnabled
      ? reportsRepo.getReportsSlaCounts(currentScope)
      : Promise.resolve(null),
    sections.sla && context.operationalSlaEnabled
      ? reportsRepo.getReportsSlaCounts(previousScope)
      : Promise.resolve(null),
  ]);

  const averageTicketCents = averageSaleCents(current) ?? 0;
  const placedOrders = current.orderCount + current.cancelledCount + current.refundedCount;
  const cancelledRatePercent =
    placedOrders > 0 ? roundOne((current.cancelledCount / placedOrders) * 100) : 0;
  const orderCountComparison = comparison(current.orderCount, previous.orderCount);
  const products: AdvancedReportsDTO['products'] = {
    ...buildProductViews(productRows, hasBase, sections.productDetails ? LISTED_PRODUCTS : 5),
    stopped:
      sections.productDetails && hasBase && period.durationDays >= MINIMUM_DAYS_TO_STOP
        ? await findStoppedProducts(context, productRows)
        : [],
    addOns: namedSales(addOnRows),
    combos: namedSales(comboRows),
  };
  const hours = buildHourPatterns(hourRows, current.orderCount, period.durationDays);
  if (sections.hours) {
    hours.strongestWeekday = strongestWeekday(
      days,
      current.orderCount,
      firstOrder && businessDate(context.schedule, firstOrder),
    );
  }
  const acceptanceComparison = durationComparison(
    currentDurations.averageAcceptanceSeconds,
    currentDurations.acceptanceSampleSize,
    previousDurations.averageAcceptanceSeconds,
    previousDurations.acceptanceSampleSize,
    ADVANCED_REPORT_THRESHOLDS.minimumAcceptanceChangeSeconds,
  );
  const preparationComparison = durationComparison(
    currentDurations.averagePreparationSeconds,
    currentDurations.preparationSampleSize,
    previousDurations.averagePreparationSeconds,
    previousDurations.preparationSampleSize,
    ADVANCED_REPORT_THRESHOLDS.minimumPreparationChangeSeconds,
  );
  const bottleneck = buildBottleneck(
    currentDurations,
    previousDurations,
    durationHourRows,
    acceptanceComparison,
    preparationComparison,
  );

  const modalities = (['DELIVERY', 'PICKUP', 'DINE_IN'] as const).map((modality) => {
    const rows = modalityRows.filter((row) => row.modality === modality);
    const orderCount = rows.reduce((total, row) => total + row.orderCount, 0);
    const salesCents = rows.reduce((total, row) => total + safeNumber(row.salesCents), 0);
    const cancelledOrders = rows.reduce((total, row) => total + row.cancelledOrders, 0);
    return {
      modality,
      label:
        modality === 'DELIVERY' ? 'Entrega' : modality === 'DINE_IN' ? 'Mesa' : 'Retirada e balcão',
      orderCount,
      sharePercent: current.orderCount > 0 ? roundOne((orderCount / current.orderCount) * 100) : 0,
      salesCents,
      averageTicketCents: orderCount > 0 ? Math.round(salesCents / orderCount) : 0,
      cancelledOrders,
      cancelledRatePercent:
        orderCount + cancelledOrders > 0
          ? roundOne((cancelledOrders / (orderCount + cancelledOrders)) * 100)
          : 0,
    };
  });

  const sla =
    currentSla && previousSla
      ? {
          attentionOrders: currentSla.attentionOrders,
          criticalOrders: currentSla.criticalOrders,
          comparison: comparison(currentSla.attentionOrders, previousSla.attentionOrders),
        }
      : null;
  const points: SeriesPoint[] =
    period.granularity === 'HOUR'
      ? hourlySeries(hourSeries.map((row) => ({ ...row, salesCents: safeNumber(row.salesCents) })))
      : dailySeries(days, period.granularity);
  const series = (sections.series ? points : []).map((point) => ({
    ...point,
    ...seriesLabels(point.key, period),
  }));
  const insights = buildAdvancedReportInsights({
    currentOperationalOrders: current.orderCount,
    previousOperationalOrders: previous.orderCount,
    operationalOrdersChangePercent: orderCountComparison.changePercent,
    productMovements: products.movements,
    bottleneck,
    modalities,
    peakHour: hours.peak,
  });

  return {
    period: {
      preset: period.preset,
      label: period.label,
      comparisonLabel: period.comparisonLabel,
      startLocalDate: period.startLocalDate,
      endLocalDate: period.endLocalDate,
      todayLocalDate: period.todayLocalDate,
      timeZone: context.timeZone,
      granularity: period.granularity,
    },
    summary: {
      salesCents: current.salesCents,
      orderCount: current.orderCount,
      averageTicketCents,
      pendingCents: current.pendingCents,
      cancelledOrders: current.cancelledCount,
      cancelledRatePercent,
      refundedOrders: current.refundedCount,
      refundedCents: current.refundedCents,
      previous: hasBase
        ? {
            salesCents: previous.salesCents,
            orderCount: previous.orderCount,
            averageTicketCents: averageSaleCents(previous) ?? 0,
            cancelledOrders: previous.cancelledCount,
          }
        : null,
      comparisons: {
        sales: comparison(current.salesCents, previous.salesCents),
        orderCount: orderCountComparison,
        averageTicket: comparison(averageTicketCents, averageSaleCents(previous) ?? 0),
        cancelledOrders: comparison(current.cancelledCount, previous.cancelledCount),
      },
    },
    series,
    products,
    hours,
    operation: {
      averageAcceptanceSeconds:
        currentDurations.averageAcceptanceSeconds === null
          ? null
          : Math.round(currentDurations.averageAcceptanceSeconds),
      acceptanceSampleSize: currentDurations.acceptanceSampleSize,
      acceptanceComparison,
      averagePreparationSeconds:
        currentDurations.averagePreparationSeconds === null
          ? null
          : Math.round(currentDurations.averagePreparationSeconds),
      preparationSampleSize: currentDurations.preparationSampleSize,
      preparationComparison,
      bottleneck,
      sla,
    },
    modalities,
    channels: buildChannels(modalityRows),
    insights,
    intelligenceState:
      current.orderCount >= ADVANCED_REPORT_THRESHOLDS.minimumInsightOrders &&
      previous.orderCount >= ADVANCED_REPORT_THRESHOLDS.minimumInsightOrders
        ? 'READY'
        : 'INSUFFICIENT',
  };
}
