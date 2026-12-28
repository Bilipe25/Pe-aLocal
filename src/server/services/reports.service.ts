import 'server-only';

import { unstable_cache } from 'next/cache';

import {
  ADVANCED_REPORT_THRESHOLDS,
  buildAdvancedReportInsights,
} from '@/domain/reports/advanced-report-insights';
import { weekdayIndex } from '@/domain/ai/forecast';
import { addLocalDays, resolveReportPeriod } from '@/domain/reports/report-period';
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
    label: `${Math.abs(changePercent).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}% ${changePercent > 0 ? 'acima' : 'abaixo'} do intervalo anterior`,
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

function seriesLabels(key: string, granularity: ReportSeriesGranularity, durationDays: number) {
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
  return {
    label: localDateLabel(key, { day: '2-digit', month: 'short' }),
    fullLabel:
      granularity === 'WEEK'
        ? `Semana de ${localDateLabel(key, { day: '2-digit', month: 'long' })}`
        : localDateLabel(key, { day: '2-digit', month: 'long', year: 'numeric' }),
  };
}

type SeriesPoint = { key: string; orderCount: number; salesCents: number };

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

function buildProductViews(
  rows: reportsRepo.ProductTrendRow[],
  hasBase: boolean,
): AdvancedReportsDTO['products'] {
  const top = rows
    .filter((row) => row.currentQuantity > 0)
    .sort(
      (left, right) =>
        right.currentQuantity - left.currentQuantity ||
        left.productId.localeCompare(right.productId),
    )
    .slice(0, 5)
    .map((row) => ({ productId: row.productId, name: row.name, quantity: row.currentQuantity }));

  // Sem período anterior, todo produto pareceria novo.
  const movements = (hasBase ? rows : [])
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
            label: 'Novo no período',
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
      : `A média ficou ${formatDurationCompact(selected.comparison.changeSeconds)} mais lenta que no intervalo anterior.`,
    currentAverageSeconds: Math.round(selected.currentAverage),
    previousAverageSeconds: Math.round(selected.previousAverage),
    changeSeconds: selected.comparison.changeSeconds,
    peakWindow,
  };
}

function buildTrend(
  currentOrders: number,
  previousOrders: number,
  comparisonValue: ReportMetricComparison,
): AdvancedReportsDTO['trend'] {
  if (
    currentOrders < ADVANCED_REPORT_THRESHOLDS.minimumInsightOrders ||
    previousOrders < ADVANCED_REPORT_THRESHOLDS.minimumInsightOrders ||
    comparisonValue.changePercent === null
  ) {
    return {
      direction: 'INSUFFICIENT',
      label: 'Sem tendência comparável',
      description: 'Ainda não há base suficiente para descrever uma mudança com segurança.',
      sampleSize: currentOrders,
    };
  }
  if (
    Math.abs(comparisonValue.changePercent) <
    ADVANCED_REPORT_THRESHOLDS.minimumCommercialChangePercent
  ) {
    return {
      direction: 'STABLE',
      label: 'Movimento estável',
      description: 'A variação ficou abaixo do limite considerado relevante.',
      sampleSize: currentOrders,
    };
  }
  const growing = comparisonValue.changePercent > 0;
  return {
    direction: growing ? 'GROWING' : 'DECLINING',
    label: growing ? 'Tendência de crescimento' : 'Tendência de queda',
    description: `${Math.abs(comparisonValue.changePercent).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}% ${growing ? 'acima' : 'abaixo'} do intervalo anterior. Histórico, não previsão.`,
    sampleSize: currentOrders,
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
      'advanced-reports-v2',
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
  hours: boolean;
  operation: boolean;
  modalities: boolean;
  sla: boolean;
}

const ALL_SECTIONS: ReportSections = {
  series: true,
  products: true,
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
        ? reportsRepo.getReportsProductTrends(currentScope, previousScope, 25, 'mais')
        : reportsRepo.getReportsProductTrends(currentScope, previousScope)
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
  const products = buildProductViews(productRows, hasBase);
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

  const modalityByName = new Map(modalityRows.map((row) => [row.modality, row]));
  const modalities = (['DELIVERY', 'PICKUP', 'DINE_IN'] as const).map((modality) => {
    const row = modalityByName.get(modality);
    const orderCount = row?.orderCount ?? 0;
    const salesCents = safeNumber(row?.salesCents ?? 0);
    const cancelledOrders = row?.cancelledOrders ?? 0;
    return {
      modality,
      label: modality === 'DELIVERY' ? 'Entrega' : modality === 'DINE_IN' ? 'Salão' : 'Retirada',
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
      ? hourSeries.map((row) => ({ ...row, salesCents: safeNumber(row.salesCents) }))
      : dailySeries(days, period.granularity);
  const series = (sections.series ? points : []).map((point) => ({
    ...point,
    ...seriesLabels(point.key, period.granularity, period.durationDays),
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
      comparisons: {
        sales: comparison(current.salesCents, previous.salesCents),
        orderCount: orderCountComparison,
        averageTicket: comparison(averageTicketCents, averageSaleCents(previous) ?? 0),
        cancelledOrders: comparison(current.cancelledCount, previous.cancelledCount),
      },
    },
    trend: buildTrend(current.orderCount, previous.orderCount, orderCountComparison),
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
    insights,
    intelligenceState:
      current.orderCount >= ADVANCED_REPORT_THRESHOLDS.minimumInsightOrders &&
      previous.orderCount >= ADVANCED_REPORT_THRESHOLDS.minimumInsightOrders
        ? 'READY'
        : 'INSUFFICIENT',
  };
}
