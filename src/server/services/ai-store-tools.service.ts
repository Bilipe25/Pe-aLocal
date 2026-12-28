import 'server-only';

import { matchProduct } from '@/domain/ai/assistant-actions';
import { weekdayAverages } from '@/domain/ai/forecast';
import {
  clampPeriod,
  isAdvancedTool,
  parseToolCall,
  storeToolDefinitions,
  type StoreToolArgs,
} from '@/domain/ai/store-tools';
import { addLocalDays, resolveReportPeriod } from '@/domain/reports/report-period';
import { averageSaleCents } from '@/domain/reports/store-sales';
import { businessDate } from '@/features/stores/next-business-day';
import { formatCurrency } from '@/lib/utils';
import type { AiToolCall } from '@/server/ai';
import { getDb } from '@/server/database/client';
import * as reportsRepo from '@/server/repositories/reports.repository';
import type { AiToolbox } from '@/server/services/ai-assistant.service';
import { getDailyPoints } from '@/server/services/ai-store-facts.service';
import type { ReportsServiceContext } from '@/server/services/reports.service';
import { getComparedSales } from '@/server/services/store-sales.service';

export interface StoreToolContext extends ReportsServiceContext {
  /** Plano com relatórios avançados e permissão para vê-los. */
  advanced: boolean;
}

const decimal = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });

function dateLabel(localDate: string) {
  const [year, month, day] = localDate.split('-');
  return `${day}/${month}/${year}`;
}

function changeLabel(current: number, previous: number) {
  if (previous === 0) return current > 0 ? 'sem base anterior' : 'igual';
  const percent = ((current - previous) / previous) * 100;
  if (Math.abs(percent) < 1) return 'estável';
  return `${percent > 0 ? '+' : '−'}${decimal.format(Math.abs(percent))}%`;
}

function scopes(context: StoreToolContext, start: string, end: string, now: Date) {
  const period = resolveReportPeriod(
    { preset: 'CUSTOM', startLocalDate: start, endLocalDate: end },
    context.schedule,
    now,
  );
  const base = { tenantId: context.tenantId, storeId: context.storeId, timeZone: context.timeZone };
  return {
    period,
    current: { ...base, ...period.current },
    previous: { ...base, ...period.previous },
  };
}

async function salesForPeriod(
  context: StoreToolContext,
  args: StoreToolArgs['vendas_periodo'],
  today: string,
  now: Date,
) {
  const range = clampPeriod(args.inicio, args.fim, today);
  if (!range) return 'Período no futuro: ainda não há vendas.';
  const { period } = scopes(context, range.start, range.end, now);
  const { current, previous, hasBase } = await getComparedSales(context, context.schedule, period);
  const lines = [
    `De ${dateLabel(range.start)} a ${dateLabel(range.end)}: ${current.orderCount} pedidos, vendas ${formatCurrency(current.salesCents)} (falta receber ${formatCurrency(current.pendingCents)}), média por pedido ${formatCurrency(averageSaleCents(current) ?? 0)}, ${current.cancelledCount} cancelados.`,
  ];
  if (hasBase) {
    lines.push(
      `Período anterior, com os mesmos dias da semana (${dateLabel(period.previousStartLocalDate)} a ${dateLabel(period.previousEndLocalDate)}${range.end === today ? ', até a mesma hora' : ''}): ${previous.orderCount} pedidos (${changeLabel(current.orderCount, previous.orderCount)}), vendas ${formatCurrency(previous.salesCents)} (${changeLabel(current.salesCents, previous.salesCents)}).`,
    );
  } else {
    lines.push('Sem período anterior para comparar: a loja ainda não vendia.');
  }
  return lines.join('\n');
}

async function productSales(
  context: StoreToolContext,
  args: StoreToolArgs['vendas_produto'],
  today: string,
  now: Date,
) {
  const products = await getDb().product.findMany({
    where: { tenantId: context.tenantId, storeId: context.storeId, archivedAt: null },
    select: { id: true, name: true, basePrice: true, isAvailable: true, isSoldOut: true },
  });
  const product = matchProduct(args.produto, products);
  if (!product) {
    return `Não achei um único produto chamado "${args.produto}". Peça o nome exato ao dono.`;
  }
  const range = clampPeriod(args.inicio ?? addLocalDays(today, -29), args.fim ?? today, today);
  if (!range) return 'Período no futuro: ainda não há vendas.';
  const { current, previous } = scopes(context, range.start, range.end, now);
  const [a, b] = await Promise.all([
    reportsRepo.getProductSales(current, product.id),
    reportsRepo.getProductSales(previous, product.id),
  ]);
  const state = product.isSoldOut ? 'esgotado' : product.isAvailable ? 'à venda' : 'pausado';
  return [
    `${product.name} de ${dateLabel(range.start)} a ${dateLabel(range.end)}: ${a.quantity} vendidos em ${a.orders} pedidos, ${formatCurrency(a.revenueCents)} (com adicionais).`,
    `Período anterior: ${b.quantity} vendidos (${changeLabel(a.quantity, b.quantity)}).`,
    `Hoje: preço ${formatCurrency(product.basePrice)}, ${state}.`,
  ].join('\n');
}

async function productRanking(
  context: StoreToolContext,
  args: StoreToolArgs['ranking_produtos'],
  today: string,
  now: Date,
) {
  const range = clampPeriod(args.inicio, args.fim, today);
  if (!range) return 'Período no futuro: ainda não há vendas.';
  const { current, previous } = scopes(context, range.start, range.end, now);
  const rows = await reportsRepo.getReportsProductTrends(current, previous, 10, args.ordem);
  const sold = rows.filter((row) => Number(row.currentQuantity) > 0 || args.ordem === 'menos');
  const sorted = [...sold].sort((x, y) =>
    args.ordem === 'menos'
      ? Number(x.currentQuantity) - Number(y.currentQuantity)
      : Number(y.currentQuantity) - Number(x.currentQuantity),
  );
  if (sorted.length === 0) return 'Nenhum produto vendido nesse período.';
  const lines = sorted
    .slice(0, 10)
    .map(
      (row, index) =>
        `${index + 1}. ${row.name}: ${row.currentQuantity} (antes ${row.previousQuantity}, ${changeLabel(Number(row.currentQuantity), Number(row.previousQuantity))})`,
    );
  return [
    `${args.ordem === 'menos' ? 'Menos' : 'Mais'} vendidos de ${dateLabel(range.start)} a ${dateLabel(range.end)}:`,
    ...lines,
    ...(args.ordem === 'menos'
      ? ['(Só aparecem produtos que venderam neste período ou no anterior.)']
      : []),
  ].join('\n');
}

async function salesByWeekday(
  context: StoreToolContext,
  args: StoreToolArgs['vendas_por_dia_semana'],
  today: string,
  now: Date,
) {
  const end = addLocalDays(today, -1);
  const start = addLocalDays(today, -7 * args.semanas);
  const points = await getDailyPoints(context, start, end, now);
  const lines = weekdayAverages(points, start, end).map(
    (day) =>
      `${day.weekday}: ${decimal.format(day.averageOrders)} pedidos e ${formatCurrency(day.averageValueCents)} em média`,
  );
  return [`Média por dia da semana de ${dateLabel(start)} a ${dateLabel(end)}:`, ...lines].join(
    '\n',
  );
}

/** As ferramentas da loja ativa para o assistente. */
export function createStoreToolbox(context: StoreToolContext): AiToolbox {
  return {
    definitions: storeToolDefinitions({ advanced: context.advanced }),
    async execute(call: AiToolCall) {
      const parsed = parseToolCall(call.name, call.arguments);
      if ('error' in parsed) return parsed.error;
      if (!context.advanced && isAdvancedTool(parsed.name)) {
        return 'Esse dado é dos Relatórios avançados, que não estão no plano da loja.';
      }
      const now = new Date();
      const today = businessDate(context.schedule, now);
      switch (parsed.name) {
        case 'vendas_periodo':
          return salesForPeriod(context, parsed.args, today, now);
        case 'vendas_produto':
          return productSales(context, parsed.args, today, now);
        case 'ranking_produtos':
          return productRanking(context, parsed.args, today, now);
        case 'vendas_por_dia_semana':
          return salesByWeekday(context, parsed.args, today, now);
      }
    },
  };
}
