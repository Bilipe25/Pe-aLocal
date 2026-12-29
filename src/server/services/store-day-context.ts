import 'server-only';

import { Prisma } from '@prisma/client';

import { addLocalDays } from '@/features/stores/availability';
import {
  businessDate,
  businessDayStart,
  type StoreSchedule,
} from '@/features/stores/next-business-day';
import { getDb } from '@/server/database/client';
import { BusinessRuleError, NotFoundError } from '@/server/errors';

import { lockStore } from './courier-ledger';
import { isRetryableTransactionError } from './dining-table-session.service';

export interface DayScope {
  tenantId: string;
  storeId: string;
}
export interface DayActor extends DayScope {
  userId: string;
}
type Tx = Prisma.TransactionClient;

const MAX_ATTEMPTS = 4;

/** Todas as consultas da leitura enxergam a mesma foto do banco. */
export function readDays<T>(operation: (tx: Tx) => Promise<T>): Promise<T> {
  return getDb().$transaction(operation, {
    isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
    maxWait: 5_000,
    timeout: 20_000,
  });
}

/**
 * Gravações do dia entram uma por vez: a trava da loja vem primeiro e só então os
 * números são lidos, já com o que a anterior gravou. O acerto do entregador usa a mesma
 * trava. Por isso o isolamento aqui é o padrão, e não a foto única da leitura.
 */
export async function writeDay<T>(scope: DayScope, operation: (tx: Tx) => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await getDb().$transaction(
        async (tx) => {
          await lockStore(tx, scope);
          return operation(tx);
        },
        { maxWait: 5_000, timeout: 20_000 },
      );
    } catch (error) {
      if (!isRetryableTransactionError(error) || attempt === MAX_ATTEMPTS) throw error;
      await new Promise((resolve) => setTimeout(resolve, attempt * 30 * (1 + Math.random())));
    }
  }
}

export interface DayContext extends DayScope {
  schedule: StoreSchedule;
  timeZone: string;
  enabledAt: Date;
  now: Date;
}

/** Até onde o sistema procura dias esquecidos. */
export const FORGOTTEN_DAYS = 7;

/** Nulo com a chave da loja desligada: nada do Fechamento aparece. */
export async function findDayContext(
  tx: Tx,
  { tenantId, storeId }: DayScope,
  now: Date,
): Promise<DayContext | null> {
  const store = await tx.store.findFirst({
    where: { id: storeId, tenantId },
    select: {
      timeZone: true,
      closingSettings: { select: { enabled: true, enabledAt: true } },
      openingHours: {
        where: { isActive: true },
        select: { dayOfWeek: true, openTime: true, closeTime: true },
      },
      scheduleExceptions: {
        where: { date: { gte: new Date(now.getTime() - (FORGOTTEN_DAYS + 2) * 86_400_000) } },
        select: { date: true, type: true, openTime: true, closeTime: true },
      },
    },
  });
  if (!store) throw new NotFoundError('Loja');
  if (!store.closingSettings?.enabled || !store.closingSettings.enabledAt) return null;
  return {
    tenantId,
    storeId,
    now,
    timeZone: store.timeZone,
    enabledAt: store.closingSettings.enabledAt,
    schedule: store,
  };
}

export async function requireDayContext(tx: Tx, scope: DayScope, now: Date) {
  const context = await findDayContext(tx, scope, now);
  if (!context) throw new BusinessRuleError('O Fechamento do dia não está ligado nesta loja.');
  return context;
}

export interface DayWindow {
  date: string;
  from: Date;
  to: Date;
  /** Começa no fechamento anterior: o que ficou de fora dele por segundos entra aqui. */
  afterClosing: boolean;
}

/**
 * Os dias são contíguos: cada um vai do fechamento do anterior (ou da virada) até a
 * virada seguinte. Um dia já registrado mantém o início, mesmo que o horário mude.
 */
export async function dayWindow(tx: Tx, context: DayContext, date: string): Promise<DayWindow> {
  const rows = await tx.storeDay.findMany({
    where: {
      storeId: context.storeId,
      date: { in: [addLocalDays(date, -1), date, addLocalDays(date, 1)] },
    },
    select: { date: true, startsAt: true, endsAt: true },
  });
  return windowFrom(rows, context.schedule, date);
}

/** O mesmo, com as linhas já lidas: a do dia, a anterior e a seguinte. */
export function windowFrom(
  rows: readonly { date: string; startsAt: Date; endsAt: Date | null }[],
  schedule: StoreSchedule,
  date: string,
): DayWindow {
  const following = addLocalDays(date, 1);
  const row = (value: string) => rows.find((item) => item.date === value);
  const closedBefore = row(addLocalDays(date, -1))?.endsAt ?? null;
  return {
    date,
    from: row(date)?.startsAt ?? closedBefore ?? businessDayStart(schedule, date),
    to: row(date)?.endsAt ?? row(following)?.startsAt ?? businessDayStart(schedule, following),
    afterClosing: closedBefore !== null,
  };
}

/** O dia que recebe as vendas de agora: hoje ou, se hoje já fechou, o próximo. */
export async function currentDay(tx: Tx, context: DayContext) {
  const today = businessDate(context.schedule, context.now);
  const closed = await tx.storeDay.findFirst({
    where: { storeId: context.storeId, date: today, closedAt: { not: null } },
    select: { id: true },
  });
  return { today, date: closed ? addLocalDays(today, 1) : today, todayClosed: closed !== null };
}

/** Linha do dia, criada no primeiro uso com o início já definido. */
export async function ensureDay(tx: Tx, context: DayContext, date: string) {
  const { storeId, tenantId } = context;
  const existing = await tx.storeDay.findUnique({ where: { storeId_date: { storeId, date } } });
  if (existing) return existing;
  const { from } = await dayWindow(tx, context, date);
  return tx.storeDay.create({ data: { tenantId, storeId, date, startsAt: from } });
}

export function firstDate(context: DayContext) {
  return businessDate(context.schedule, context.enabledAt);
}
