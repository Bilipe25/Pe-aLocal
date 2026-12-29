import 'server-only';

import { createHash } from 'node:crypto';

import type { Prisma } from '@prisma/client';

import {
  applyAdjustments,
  averageTicket,
  cashCheck,
  dayDrawer,
  daySales,
  moneyForm,
  type AdjustmentTarget,
  type MoneyForm,
} from '@/domain/store-day/summary';
import { addLocalDays } from '@/features/stores/availability';
import { businessDate } from '@/features/stores/next-business-day';
import { getDb } from '@/server/database/client';
import { BusinessRuleError, NotFoundError } from '@/server/errors';
import * as auditRepo from '@/server/repositories/audit-log.repository';
import type {
  ClosedDayDto,
  CloseDayResult,
  CourierShiftDto,
  DayAdjustmentDto,
  DayListItemDto,
  StoreDaySummary,
  StoreDayView,
} from '@/types/store-day';

import {
  currentDay,
  dayWindow,
  ensureDay,
  findDayContext,
  firstDate,
  FORGOTTEN_DAYS,
  readDays,
  requireDayContext,
  windowFrom,
  writeDay,
  type DayActor,
  type DayContext,
  type DayScope,
} from './store-day-context';
import {
  loadDayCouriers,
  loadDayFacts,
  loadDayLines,
  loadMovements,
  paidShifts,
  refundForm,
  userNames,
} from './store-day-lines';

type Tx = Prisma.TransactionClient;

export async function isDayClosingEnabled({ tenantId, storeId }: DayScope) {
  const settings = await getDb().storeClosingSettings.findFirst({
    where: { storeId, tenantId, enabled: true },
    select: { storeId: true },
  });
  return settings !== null;
}

export async function isDayClosed({ tenantId, storeId }: DayScope, date: string) {
  const day = await getDb().storeDay.findFirst({
    where: { tenantId, storeId, date, closedAt: { not: null } },
    select: { id: true },
  });
  return day !== null;
}

/** Tudo do dia, calculado das tabelas de origem: não existe soma guardada à parte. */
async function readDay(tx: Tx, context: DayContext, date: string) {
  const window = await dayWindow(tx, context, date);
  const row = await tx.storeDay.findUnique({
    where: { storeId_date: { storeId: context.storeId, date } },
  });
  const movements = await loadMovements(tx, row?.id ?? null);
  const loaded = await loadDayLines(tx, context, window, movements.rows);
  const facts = await loadDayFacts(tx, context, window);
  const couriers = await loadDayCouriers(tx, context, window);
  const { lines, orderCount } = loaded;

  const sales = daySales(lines);
  const receipts: Record<MoneyForm, number> = { PIX: 0, CARD: 0, CASH: 0 };
  const received = new Map<string | null, number>();
  for (const line of lines) {
    if (line.source !== 'TABLE_PAYMENT' && (line.source !== 'ORDER' || line.refunded)) continue;
    receipts[line.form] += 1;
    if (line.form !== 'CASH') continue;
    const inStore = line.amountCents - (line.source === 'ORDER' ? line.courierCents : 0);
    if (inStore <= 0) continue;
    const who = line.receivedById ?? null;
    received.set(who, (received.get(who) ?? 0) + inStore);
  }
  const names = await userNames(tx, [...received.keys()]);
  const pending = {
    orders: facts.openOrders,
    orderNumbers: facts.openOrderNumbers,
    orderId: facts.openOrderId,
    pixOrderId: facts.pixOrderId,
    tables: facts.openTables,
    pixCount: facts.pixCount,
    pixCents: facts.pixCents,
    couriers: couriers.filter((courier) => courier.status !== 'SETTLED').length,
  };
  const summary: StoreDaySummary = {
    date,
    timeZone: context.timeZone,
    startsAt: window.from.toISOString(),
    openingCents: row?.openingCents ?? null,
    sales,
    receipts,
    orderCount,
    averageCents: averageTicket(sales.totalCents, orderCount),
    drawer: dayDrawer(row?.openingCents ?? 0, lines),
    withCouriersCents: couriers
      .filter((courier) => courier.status !== 'SETTLED')
      .reduce((sum, courier) => sum + courier.initialCents + courier.cashCents, 0),
    deliveryFeeCents: loaded.deliveryFeeCents,
    serviceFeeCents: facts.serviceFeeCents,
    discountCents: loaded.discountCents,
    cancelled: facts.cancelled,
    refunded: loaded.refunded,
    untrackedDeliveryCents: loaded.untrackedDeliveryCents,
    cashReceivers: [...received]
      .map(([id, cents]) => ({ name: (id && names.get(id)) || 'Equipe', cents }))
      .sort((left, right) => right.cents - left.cents),
    movements: movements.dtos,
    couriers,
    pending,
  };
  // Vai para a tela de quem não vê as vendas: embaralhado, não revela os totais.
  const numbers = [
    date,
    summary.openingCents,
    ...Object.values(sales.forms),
    summary.drawer.expectedCents,
    lines.length,
    summary.withCouriersCents,
    pending.orders,
    pending.tables,
    pending.pixCount,
    pending.pixCents,
    pending.couriers,
  ].join('|');
  const stamp = createHash('sha256').update(`${context.storeId}|${numbers}`).digest('hex');
  return { row, window, lines, facts, summary, stamp };
}

/** Dias que já viraram, tiveram movimento e ninguém fechou. */
async function forgottenDays(tx: Tx, context: DayContext, before: string) {
  const { tenantId, storeId, schedule } = context;
  const earliest = addLocalDays(before, -FORGOTTEN_DAYS);
  const first = firstDate(context);
  const dates: string[] = [];
  for (
    let date = first > earliest ? first : earliest;
    date < before;
    date = addLocalDays(date, 1)
  ) {
    dates.push(date);
  }
  if (!dates.length) return [];
  const rows = await tx.storeDay.findMany({
    where: { storeId, date: { gte: addLocalDays(dates[0]!, -1), lte: before } },
    select: {
      date: true,
      startsAt: true,
      endsAt: true,
      closedAt: true,
      openingCents: true,
      _count: { select: { movements: true } },
    },
  });
  const closed = new Set(rows.filter((row) => row.closedAt).map((row) => row.date));
  const used = new Set(
    rows
      .filter((row) => row.openingCents !== null || row._count.movements > 0)
      .map((row) => row.date),
  );
  const windows = dates
    .filter((date) => !closed.has(date) && !used.has(date))
    .map((date) => windowFrom(rows, schedule, date));
  if (windows.length) {
    const during = { gte: windows[0]!.from, lt: windows.at(-1)!.to };
    const store = { tenantId, storeId };
    const paid = await tx.payment.findMany({
      where: { status: 'PAID', paidAt: during, order: { is: store } },
      select: { paidAt: true },
    });
    const table = await tx.diningSessionPayment.findMany({
      where: { ...store, status: 'CONFIRMED', confirmedAt: during },
      select: { confirmedAt: true },
    });
    const instants = [
      ...paid.map((payment) => payment.paidAt!),
      ...table.map((payment) => payment.confirmedAt!),
    ];
    for (const { date, from, to } of windows) {
      if (instants.some((at) => at >= from && at < to)) used.add(date);
    }
  }
  return dates.filter((date) => used.has(date) && !closed.has(date)).reverse();
}

async function viewDay(tx: Tx, context: DayContext, requested?: string): Promise<StoreDayView> {
  const { tenantId, storeId } = context;
  const current = await currentDay(tx, context);
  const date = requested ?? current.date;
  if (date > current.date || date < firstDate(context)) throw new NotFoundError('Dia');
  const { summary, stamp } = await readDay(tx, context, date);
  const lastClosed = await tx.storeDay.findFirst({
    where: { storeId, closedAt: { not: null }, date: { lt: date } },
    orderBy: { date: 'desc' },
    select: { countedCents: true },
  });
  const program = await tx.courierProgram.findFirst({
    where: { storeId, tenantId, enabled: true },
    select: { storeId: true },
  });
  const tables = await tx.storeDiningTable.count({ where: { storeId, tenantId } });
  return {
    summary,
    kind: date < current.date ? 'PAST' : current.todayClosed ? 'NEXT' : 'TODAY',
    suggestedOpeningCents: lastClosed?.countedCents ?? null,
    usesCouriers: program !== null || summary.couriers.length > 0,
    usesTables: tables > 0,
    stamp,
    forgotten: (await forgottenDays(tx, context, current.today)).filter((item) => item !== date),
  };
}

export function getStoreDayView(scope: DayScope, date?: string, now = new Date()) {
  return readDays(async (tx) => viewDay(tx, await requireDayContext(tx, scope, now), date));
}

/** Para o Início: dias esquecidos e se falta o troco de hoje. Nulo com a chave desligada. */
export function getStoreDayNotice(scope: DayScope, now = new Date()) {
  return readDays(async (tx) => {
    const context = await findDayContext(tx, scope, now);
    if (!context) return null;
    const current = await currentDay(tx, context);
    const day = await tx.storeDay.findUnique({
      where: { storeId_date: { storeId: scope.storeId, date: current.date } },
      select: { openingCents: true },
    });
    return {
      today: current.today,
      date: current.date,
      todayClosed: current.todayClosed,
      needsOpening: day?.openingCents == null,
      forgotten: await forgottenDays(tx, context, current.today),
    };
  });
}

function audit(
  tx: Tx,
  actor: DayActor,
  action: 'CREATE' | 'UPDATE' | 'STATUS_CHANGE',
  entityId: string,
  metadata: Prisma.InputJsonObject,
) {
  return auditRepo.createAuditLog({ ...actor, action, entity: 'StoreDay', entityId, metadata }, tx);
}

/** Troco com que o caixa começou. Pode ser corrigido até o dia fechar. */
export function setOpeningFloat(
  actor: DayActor,
  input: { date: string; amountCents: number },
  now = new Date(),
) {
  return writeDay(actor, async (tx) => {
    const context = await requireDayContext(tx, actor, now);
    const current = await currentDay(tx, context);
    if (input.date > current.date || input.date < firstDate(context))
      throw new NotFoundError('Dia');
    const day = await ensureDay(tx, context, input.date);
    if (day.closedAt) throw new BusinessRuleError('Este dia já foi fechado.');
    if (day.openingCents === input.amountCents) return;
    await tx.storeDay.update({
      where: { id: day.id },
      data: { openingCents: input.amountCents, openingById: actor.userId, openingAt: now },
    });
    await audit(tx, actor, 'UPDATE', day.id, {
      change: 'OPENING_FLOAT',
      date: input.date,
      from: day.openingCents,
      to: input.amountCents,
    });
  });
}

export interface MovementInput {
  id: string;
  direction: 'IN' | 'OUT';
  amountCents: number;
  reason: string;
  /** Dia esquecido, ao fechá-lo depois. Sem data, vale o dia em curso. */
  date?: string;
}

/** Repetir o mesmo lançamento devolve o que já foi gravado. */
export function registerCashMovement(actor: DayActor, input: MovementInput, now = new Date()) {
  return writeDay(actor, async (tx) => {
    const context = await requireDayContext(tx, actor, now);
    if (await isRepeated(tx, actor, input.id)) return;
    const current = await currentDay(tx, context);
    const date = input.date ?? current.date;
    if (date > current.date || date < firstDate(context)) throw new NotFoundError('Dia');
    const day = await ensureDay(tx, context, date);
    if (day.closedAt) throw new BusinessRuleError('Este dia já foi fechado. Lance no dia de hoje.');
    await createMovement(tx, actor, day.id, input, now);
  });
}

async function isRepeated(tx: Tx, actor: DayActor, id: string) {
  const existing = await tx.storeCashMovement.findUnique({ where: { id } });
  if (!existing) return false;
  if (existing.storeId !== actor.storeId || existing.createdById !== actor.userId) {
    throw new BusinessRuleError('Lançamento inválido.');
  }
  return true;
}

async function createMovement(
  tx: Tx,
  actor: DayActor,
  dayId: string,
  data: Pick<MovementInput, 'id' | 'direction' | 'amountCents' | 'reason'> & {
    shiftId?: string;
    reversesId?: string;
  },
  now: Date,
) {
  const { id, direction, amountCents, reason, shiftId, reversesId } = data;
  await tx.storeCashMovement.create({
    data: {
      id,
      dayId,
      storeId: actor.storeId,
      direction,
      amountCents,
      reason,
      shiftId,
      reversesId,
      createdById: actor.userId,
      createdAt: now,
    },
  });
  await audit(tx, actor, 'CREATE', dayId, {
    change: reversesId ? 'CASH_MOVEMENT_UNDONE' : 'CASH_MOVEMENT',
    movementId: id,
    direction,
    amountCents,
    reason,
    ...(shiftId ? { shiftId } : {}),
    ...(reversesId ? { reversesId } : {}),
  });
}

/** Desfazer lança o inverso no mesmo dia; os dois continuam na lista. */
export function undoCashMovement(
  actor: DayActor,
  input: { id: string; movementId: string },
  now = new Date(),
) {
  return writeDay(actor, async (tx) => {
    await requireDayContext(tx, actor, now);
    if (await isRepeated(tx, actor, input.id)) return;
    const original = await tx.storeCashMovement.findFirst({
      where: { id: input.movementId, storeId: actor.storeId },
      include: { day: { select: { closedAt: true } } },
    });
    if (!original) throw new NotFoundError('Lançamento');
    if (original.day.closedAt) throw new BusinessRuleError('Este dia já foi fechado.');
    if (original.reversesId) throw new BusinessRuleError('Este lançamento já é uma correção.');
    const undone = await tx.storeCashMovement.findUnique({ where: { reversesId: original.id } });
    if (undone) throw new BusinessRuleError('Este lançamento já foi desfeito.');
    await createMovement(
      tx,
      actor,
      original.dayId,
      {
        id: input.id,
        direction: original.direction === 'IN' ? 'OUT' : 'IN',
        amountCents: original.amountCents,
        reason: `Desfeito: ${original.reason}`.slice(0, 200),
        shiftId: original.shiftId ?? undefined,
        reversesId: original.id,
      },
      now,
    );
  });
}

/**
 * Pagamento do entregador pelo caixa: uma retirada, uma vez por turno. Roda também
 * dentro do acerto, na mesma transação e com a loja já travada.
 */
export async function payCourierInTransaction(
  tx: Tx,
  actor: DayActor,
  input: { id: string; shiftId: string },
  now: Date,
) {
  const context = await requireDayContext(tx, actor, now);
  if (await isRepeated(tx, actor, input.id)) return;
  const shift = await tx.courierShift.findFirst({
    where: { id: input.shiftId, tenantId: actor.tenantId, storeId: actor.storeId },
    include: { receipts: { select: { fee: true } } },
  });
  if (!shift) throw new NotFoundError('Turno');
  if (!shift.closedAt) throw new BusinessRuleError('Acerte o turno antes de pagar.');
  if ((await paidShifts(tx, [shift.id])).size) {
    throw new BusinessRuleError('Este turno já foi pago pelo caixa.');
  }
  const amountCents = shift.receipts.reduce((sum, receipt) => sum + (receipt.fee ?? 0), 0);
  if (amountCents <= 0) throw new BusinessRuleError('Este turno não tem valor a pagar.');
  const name = (await userNames(tx, [shift.userId])).get(shift.userId) ?? 'Entregador';
  const { date } = await currentDay(tx, context);
  const day = await ensureDay(tx, context, date);
  await createMovement(
    tx,
    actor,
    day.id,
    {
      id: input.id,
      direction: 'OUT',
      amountCents,
      reason: `Pagamento de ${name}`.slice(0, 200),
      shiftId: shift.id,
    },
    now,
  );
}

export function payCourierFromDrawer(
  actor: DayActor,
  input: { id: string; shiftId: string },
  now = new Date(),
) {
  return writeDay(actor, async (tx) => {
    await payCourierInTransaction(tx, actor, input, now);
  });
}

export interface CloseDayInput {
  date: string;
  countedCents: number;
  note?: string;
  /** Carimbo dos números que a pessoa viu ao confirmar. */
  stamp: string;
  acceptPending: boolean;
}

/**
 * Fecha uma vez só. A loja fica travada, os números são recalculados e, se algo mudou
 * desde a tela, nada é gravado.
 */
export function closeStoreDay(
  actor: DayActor,
  input: CloseDayInput,
  now = new Date(),
): Promise<CloseDayResult> {
  return writeDay(actor, async (tx): Promise<CloseDayResult> => {
    const context = await requireDayContext(tx, actor, now);
    const { date } = input;
    const existing = await tx.storeDay.findUnique({
      where: { storeId_date: { storeId: actor.storeId, date } },
    });
    if (existing?.closedAt) {
      const names = await userNames(tx, [existing.closedById]);
      return {
        status: 'ALREADY_CLOSED',
        date,
        byName: names.get(existing.closedById!) ?? 'Equipe',
        at: existing.closedAt.toISOString(),
      };
    }
    const today = businessDate(context.schedule, now);
    if (date > today) {
      throw new BusinessRuleError('O dia de hoje já foi fechado. O próximo começa amanhã.');
    }
    if (date < firstDate(context)) throw new NotFoundError('Dia');
    const day = await readDay(tx, context, date);
    if (day.stamp !== input.stamp) {
      return { status: 'CHANGED', view: await viewDay(tx, context, date) };
    }
    const { summary, lines, facts, window } = day;
    if (summary.openingCents === null) {
      throw new BusinessRuleError('Informe o troco com que o caixa começou. Pode ser zero.');
    }
    const { orders, tables, pixCount, couriers } = summary.pending;
    if (orders + tables + pixCount + couriers > 0 && !input.acceptPending) {
      throw new BusinessRuleError('Ainda há pendências. Confirme se quer fechar assim mesmo.');
    }
    const row = await ensureDay(tx, context, date);
    await tx.storeDay.update({
      where: { id: row.id },
      data: {
        endsAt: now < window.to ? now : window.to,
        closedAt: now,
        closedById: actor.userId,
        totalCents: summary.sales.totalCents,
        expectedCents: summary.drawer.expectedCents,
        countedCents: input.countedCents,
        note: input.note || null,
        snapshot: summary as unknown as Prisma.InputJsonObject,
      },
    });
    const base = { dayId: row.id, storeId: actor.storeId };
    await tx.storeDayLine.createMany({
      data: lines.map((line) => ({
        ...base,
        source: line.source,
        sourceId: line.sourceId,
        amountCents: line.amountCents,
        form: 'form' in line ? line.form : null,
        courierCents: line.source === 'ORDER' ? line.courierCents : 0,
        refunded: 'refunded' in line ? line.refunded : false,
      })),
    });
    // Um Pix que já estava pendente em outro dia fechado continua sendo daquele dia.
    await tx.storeDayLine.createMany({
      data: facts.pendingPix.map((pix) => ({
        ...base,
        source: 'PENDING_PIX',
        sourceId: pix.id,
        amountCents: pix.cents,
        form: 'PIX',
      })),
      skipDuplicates: true,
    });
    await audit(tx, actor, 'STATUS_CHANGE', row.id, {
      change: 'CLOSED',
      date,
      totalCents: summary.sales.totalCents,
      expectedCents: summary.drawer.expectedCents,
      countedCents: input.countedCents,
      pending: { ...summary.pending },
    });
    return { status: 'CLOSED', date };
  });
}

type DayKey = { id: string; closedAt: Date | null; endsAt: Date | null };

/**
 * O que mudou nas vendas depois de fechar: Pix confirmado e pedido devolvido. Sai da
 * comparação com a lista congelada, então nenhum caminho de pagamento fica de fora.
 */
async function automaticAdjustments(tx: Tx, scope: DayScope, days: readonly DayKey[]) {
  const result = new Map<string, DayAdjustmentDto[]>(days.map((day) => [day.id, []]));
  if (!days.length) return result;
  const pending = await tx.storeDayLine.findMany({
    where: { dayId: { in: days.map((day) => day.id) }, source: 'PENDING_PIX' },
  });
  const oldest = days.reduce(
    (min, day) => (day.closedAt! < min ? day.closedAt! : min),
    days[0]!.closedAt!,
  );
  const select = {
    id: true,
    orderNumber: true,
    payment: {
      select: {
        method: true,
        status: true,
        amount: true,
        paidAt: true,
        confirmedBy: true,
        refundedAt: true,
        refundedBy: true,
        refundMethod: true,
      },
    },
  } satisfies Prisma.OrderSelect;
  const store = { tenantId: scope.tenantId, storeId: scope.storeId };
  // Folga para a devolução gravada enquanto o dia fechava.
  const since = new Date(oldest.getTime() - 5 * 60_000);
  const refundedOrders = await tx.order.findMany({
    where: { ...store, payment: { is: { status: 'REFUNDED', refundedAt: { gte: since } } } },
    select,
  });
  const frozen = refundedOrders.length
    ? await tx.storeDayLine.findMany({
        where: {
          dayId: { in: days.map((day) => day.id) },
          sourceId: { in: refundedOrders.map((order) => order.id) },
          source: { in: ['ORDER', 'TABLE_ORDER'] },
          refunded: false,
        },
      })
    : [];
  const pixIds = pending.map((line) => line.sourceId);
  const pixOrders = pixIds.length
    ? await tx.order.findMany({
        where: {
          ...store,
          id: { in: pixIds },
          payment: { is: { method: 'PIX', status: { in: ['PAID', 'REFUNDED'] } } },
        },
        select,
      })
    : [];
  const pixTables = pixIds.length
    ? await tx.diningSessionPayment.findMany({
        where: { ...store, id: { in: pixIds }, status: 'CONFIRMED' },
        select: {
          id: true,
          amountCents: true,
          confirmedAt: true,
          confirmedById: true,
          diningTableSession: { select: { diningTable: { select: { label: true } } } },
        },
      })
    : [];
  const names = await userNames(tx, [
    ...refundedOrders.map((order) => order.payment!.refundedBy),
    ...pixOrders.flatMap((order) => [order.payment!.confirmedBy, order.payment!.refundedBy]),
    ...pixTables.map((payment) => payment.confirmedById),
  ]);
  const add = (
    dayId: string,
    data: { id: string; target: AdjustmentTarget; cents: number; reason: string },
    by: string | null,
    at: Date,
  ) =>
    result.get(dayId)?.push({
      id: data.id,
      target: data.target,
      amountCents: data.cents,
      reason: data.reason,
      byName: by ? (names.get(by) ?? null) : null,
      at: at.toISOString(),
      automatic: true,
    });

  for (const line of frozen) {
    const order = refundedOrders.find((item) => item.id === line.sourceId)!;
    const payment = order.payment!;
    add(
      line.dayId,
      {
        id: `refund-${order.id}`,
        target: line.source === 'ORDER' ? (line.form as MoneyForm) : refundForm(payment),
        cents: -line.amountCents,
        reason: `Pedido #${order.orderNumber} devolvido`,
      },
      payment.refundedBy,
      payment.refundedAt!,
    );
  }
  for (const line of pending) {
    const order = pixOrders.find((item) => item.id === line.sourceId);
    const table = pixTables.find((item) => item.id === line.sourceId);
    if (order?.payment) {
      const { payment, orderNumber } = order;
      add(
        line.dayId,
        {
          id: `pix-${order.id}`,
          target: moneyForm(payment.method),
          cents: payment.amount,
          reason: `Pix do pedido #${orderNumber} confirmado`,
        },
        payment.confirmedBy,
        payment.paidAt ?? payment.refundedAt!,
      );
      if (payment.status === 'REFUNDED') {
        add(
          line.dayId,
          {
            id: `refund-${order.id}`,
            target: moneyForm(payment.method),
            cents: -payment.amount,
            reason: `Pedido #${orderNumber} devolvido`,
          },
          payment.refundedBy,
          payment.refundedAt!,
        );
      }
    }
    if (table) {
      add(
        line.dayId,
        {
          id: `pix-${table.id}`,
          target: 'PIX',
          cents: table.amountCents,
          reason: `Pix da ${table.diningTableSession.diningTable.label} confirmado`,
        },
        table.confirmedById,
        table.confirmedAt!,
      );
    }
  }
  return result;
}

/** Quem chama pode trazer também o usuário, que não existe nas tabelas consultadas. */
const storeOf = ({ tenantId, storeId }: DayScope) => ({ tenantId, storeId });

export function getClosedDay(scope: DayScope, date: string): Promise<ClosedDayDto> {
  return readDays(async (tx) => {
    const day = await tx.storeDay.findFirst({
      where: { ...storeOf(scope), date, closedAt: { not: null } },
      include: { adjustments: { orderBy: { createdAt: 'asc' } } },
    });
    if (!day) throw new NotFoundError('Fechamento');
    const summary = day.snapshot as unknown as StoreDaySummary;
    const automatic = (await automaticAdjustments(tx, scope, [day])).get(day.id)!;
    const names = await userNames(tx, [
      day.closedById,
      ...day.adjustments.map((adjustment) => adjustment.createdById),
    ]);
    const adjustments = [
      ...automatic,
      ...day.adjustments.map((adjustment): DayAdjustmentDto => ({
        id: adjustment.id,
        target: adjustment.target as AdjustmentTarget,
        amountCents: adjustment.amountCents,
        reason: adjustment.reason,
        byName: names.get(adjustment.createdById) ?? null,
        at: adjustment.createdAt.toISOString(),
        automatic: false,
      })),
    ].sort((left, right) => left.at.localeCompare(right.at));
    const original = {
      sales: summary.sales,
      expectedCents: day.expectedCents!,
      countedCents: day.countedCents!,
    };
    return {
      date,
      summary,
      countedCents: original.countedCents,
      check: cashCheck(original.expectedCents, original.countedCents),
      note: day.note,
      closedByName: names.get(day.closedById!) ?? 'Equipe',
      closedAt: day.closedAt!.toISOString(),
      adjustments,
      corrected: adjustments.length ? applyAdjustments(original, adjustments) : null,
    };
  });
}

export function addDayAdjustment(
  actor: DayActor,
  input: {
    id: string;
    date: string;
    target: AdjustmentTarget;
    amountCents: number;
    reason: string;
  },
  now = new Date(),
) {
  return writeDay(actor, async (tx) => {
    const day = await tx.storeDay.findFirst({
      where: {
        tenantId: actor.tenantId,
        storeId: actor.storeId,
        date: input.date,
        closedAt: { not: null },
      },
      include: { adjustments: true },
    });
    if (!day) throw new NotFoundError('Fechamento');
    if (day.adjustments.some((adjustment) => adjustment.id === input.id)) return;
    if (input.target === 'COUNTED') {
      const counted = day.adjustments
        .filter((adjustment) => adjustment.target === 'COUNTED')
        .reduce((sum, adjustment) => sum + adjustment.amountCents, day.countedCents!);
      if (counted + input.amountCents < 0) {
        throw new BusinessRuleError('O valor contado não pode ficar abaixo de zero.');
      }
    }
    await tx.storeDayAdjustment.create({
      data: {
        id: input.id,
        dayId: day.id,
        target: input.target,
        amountCents: input.amountCents,
        reason: input.reason,
        createdById: actor.userId,
        createdAt: now,
      },
    });
    await audit(tx, actor, 'UPDATE', day.id, {
      change: 'ADJUSTMENT',
      date: input.date,
      target: input.target,
      amountCents: input.amountCents,
      reason: input.reason,
    });
  });
}

const LIST_SIZE = 30;

export function listStoreDays(scope: DayScope, now = new Date()): Promise<DayListItemDto[]> {
  return readDays(async (tx) => {
    const context = await requireDayContext(tx, scope, now);
    const current = await currentDay(tx, context);
    const closed = await tx.storeDay.findMany({
      where: { ...storeOf(scope), closedAt: { not: null } },
      include: { adjustments: true },
      orderBy: { date: 'desc' },
      take: LIST_SIZE,
    });
    const automatic = await automaticAdjustments(tx, scope, closed);
    const open: DayListItemDto[] = [
      { date: current.date, status: 'OPEN' as const },
      ...(await forgottenDays(tx, context, current.today)).map((date) => ({
        date,
        status: 'FORGOTTEN' as const,
      })),
    ].map((item) => ({ ...item, totalCents: null, check: null, adjusted: false }));
    return [
      ...open,
      ...closed.map((day): DayListItemDto => {
        const adjustments = [
          ...automatic.get(day.id)!,
          ...day.adjustments.map((item) => ({
            target: item.target as AdjustmentTarget,
            amountCents: item.amountCents,
          })),
        ];
        const result = applyAdjustments(
          {
            sales: (day.snapshot as unknown as StoreDaySummary).sales,
            expectedCents: day.expectedCents!,
            countedCents: day.countedCents!,
          },
          adjustments,
        );
        return {
          date: day.date,
          status: 'CLOSED',
          totalCents: result.sales.totalCents,
          check: result.check,
          adjusted: adjustments.length > 0,
        };
      }),
    ].sort((left, right) => right.date.localeCompare(left.date));
  });
}

export function getCourierShift(scope: DayScope, shiftId: string, now = new Date()) {
  return readDays(async (tx): Promise<CourierShiftDto> => {
    const context = await requireDayContext(tx, scope, now);
    const shift = await tx.courierShift.findFirst({
      where: { ...storeOf(scope), id: shiftId },
      include: { receipts: { orderBy: { createdAt: 'asc' } }, entries: true, stops: true },
    });
    if (!shift) throw new NotFoundError('Turno');
    const program = await tx.courierProgram.findUnique({ where: { storeId: scope.storeId } });
    const orders = await tx.order.findMany({
      where: { ...storeOf(scope), id: { in: shift.receipts.map((receipt) => receipt.orderId) } },
      select: {
        id: true,
        orderNumber: true,
        deliveryNeighborhood: true,
        deliveryZoneName: true,
        paymentMethod: true,
      },
    });
    const byId = new Map(orders.map((order) => [order.id, order]));
    const cashCents = shift.receipts.reduce((sum, receipt) => sum + receipt.cash, 0);
    const earnedCents = shift.receipts.reduce((sum, receipt) => sum + (receipt.fee ?? 0), 0);
    return {
      shiftId,
      date: (await currentDay(tx, context)).date,
      name: (await userNames(tx, [shift.userId])).get(shift.userId) ?? 'Entregador',
      timeZone: context.timeZone,
      status: shift.closedAt ? 'SETTLED' : shift.requestedAt ? 'WAITING' : 'WORKING',
      startedAt: shift.startedAt.toISOString(),
      initialCents: shift.initial,
      cashCents,
      expectedCents: shift.initial + cashCents,
      returnedCents: shift.closedAt
        ? shift.entries.reduce((sum, entry) => sum + entry.amount, 0)
        : null,
      openStops: shift.stops.length,
      usesFee: program?.fee != null || earnedCents > 0,
      earnedCents,
      paidFromDrawer: (await paidShifts(tx, [shift.id])).size > 0,
      deliveries: shift.receipts.map((receipt) => {
        const order = byId.get(receipt.orderId);
        return {
          orderId: receipt.orderId,
          orderNumber: order?.orderNumber ?? null,
          region: order?.deliveryNeighborhood ?? order?.deliveryZoneName ?? null,
          at: receipt.createdAt.toISOString(),
          totalCents: receipt.total,
          method: receipt.method ?? order?.paymentMethod ?? null,
          cashCents: receipt.cash,
        };
      }),
    };
  });
}
