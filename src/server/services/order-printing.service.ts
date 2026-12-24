import 'server-only';

import type { OrderPrintCopy, OrderStatus, Prisma, StorePrintSettings } from '@prisma/client';

import {
  AUTO_PRINT_BACKLOG_MINUTES,
  AUTO_PRINT_STATUSES,
  autoPrintTiming,
  CANCELLATION_ALERT_MINUTES,
  minutesBefore,
  missingPrintCopies,
  PRINT_CONFIRMATION_MINUTES,
  PRINT_STATION_OFFLINE_MINUTES,
} from '@/domain/printing/auto-print';
import { isStoreFeatureAvailable } from '@/domain/entitlements/store-features';
import { SCHEDULED_ORDER_RELEASE_LEAD_MINUTES } from '@/features/stores/scheduling';
import type { PrintSettingsInput, PrintStationInput } from '@/schemas/order-printing';
import { getDb } from '@/server/database/client';
import { BusinessRuleError, NotFoundError } from '@/server/errors';
import * as auditRepo from '@/server/repositories/audit-log.repository';
import type {
  ClaimPrintResult,
  ManualPrintDTO,
  PosTicketReservation,
  PrintAlertsDTO,
  PrintSettingsDTO,
} from '@/types/order-printing';

import { getOrderTicket, type OrderTicketContext } from './order-ticket.service';

interface StoreScope {
  tenantId: string;
  storeId: string;
}

const CANDIDATE_LIMIT = 50;
const ALERT_WINDOW_MINUTES = 24 * 60;
/** O sinal do computador não precisa ser gravado a cada consulta. */
const STATION_HEARTBEAT_MINUTES = 1;
/** Fora destas etapas o papel sai como consulta e não conta como comanda impressa. */
const RECORDED_STATUSES: readonly OrderStatus[] = [...AUTO_PRINT_STATUSES, 'DELIVERED'];

const DEFAULT_SETTINGS = {
  autoPrintEnabled: false,
  kitchenCopy: true,
  courierCopy: true,
  paperWidthMm: 80,
};

function findSettings(scope: StoreScope) {
  return getDb().storePrintSettings.findFirst({
    where: { tenantId: scope.tenantId, storeId: scope.storeId },
  });
}

/** Imprimir pelo botão é de todos os planos; só a automática depende do recurso. */
export async function isAutoPrintIncluded(scope: StoreScope) {
  const entitlement = await getDb().storeEntitlement.findFirst({
    where: { tenantId: scope.tenantId, storeId: scope.storeId },
    select: { orderPrintingEnabled: true },
  });
  return isStoreFeatureAvailable(entitlement ?? {}, 'orderPrinting');
}

function paperWidth(settings: { paperWidthMm: number }) {
  return settings.paperWidthMm === 58 ? '58' : '80';
}

function stationOnline(settings: Pick<StorePrintSettings, 'stationSeenAt'>, now: Date) {
  return (
    settings.stationSeenAt !== null &&
    settings.stationSeenAt >= minutesBefore(now, PRINT_STATION_OFFLINE_MINUTES)
  );
}

function toSettingsDto(settings: StorePrintSettings | null, now: Date): PrintSettingsDTO {
  const current = settings ?? DEFAULT_SETTINGS;
  return {
    autoPrintEnabled: current.autoPrintEnabled,
    copies:
      current.kitchenCopy && current.courierCopy
        ? 'BOTH'
        : current.kitchenCopy
          ? 'KITCHEN'
          : 'COURIER',
    paperWidth: paperWidth(current),
    station: settings?.stationId
      ? {
          id: settings.stationId,
          name: settings.stationName ?? 'Computador',
          seenAt: settings.stationSeenAt?.toISOString() ?? null,
          online: stationOnline(settings, now),
        }
      : null,
  };
}

export async function getPrintSettings(scope: StoreScope): Promise<PrintSettingsDTO> {
  return toSettingsDto(await findSettings(scope), new Date());
}

export async function savePrintSettings(
  scope: StoreScope & { userId: string; autoPrintIncluded: boolean },
  input: PrintSettingsInput,
): Promise<PrintSettingsDTO> {
  if (input.autoPrintEnabled && !scope.autoPrintIncluded) {
    throw new BusinessRuleError('A impressão automática não está no plano desta loja.');
  }
  const now = new Date();
  const previous = await findSettings(scope);
  const data = {
    autoPrintEnabled: input.autoPrintEnabled,
    kitchenCopy: input.copies !== 'COURIER',
    courierCopy: input.copies !== 'KITCHEN',
    paperWidthMm: Number(input.paperWidth),
    updatedById: scope.userId,
  };
  // Ligar agora, ou pedir uma via a mais, não pode imprimir o que já foi aceito.
  const startsNow =
    input.autoPrintEnabled &&
    (!previous?.autoPrintEnabled ||
      !previous.autoPrintSince ||
      (data.kitchenCopy && !previous.kitchenCopy) ||
      (data.courierCopy && !previous.courierCopy));
  const saved = await getDb().$transaction(async (tx) => {
    const settings = await tx.storePrintSettings.upsert({
      where: { storeId_tenantId: { storeId: scope.storeId, tenantId: scope.tenantId } },
      create: {
        tenantId: scope.tenantId,
        storeId: scope.storeId,
        ...data,
        autoPrintSince: startsNow ? now : null,
      },
      update: { ...data, ...(startsNow ? { autoPrintSince: now } : {}) },
    });
    await auditRepo.createAuditLog(
      {
        tenantId: scope.tenantId,
        storeId: scope.storeId,
        userId: scope.userId,
        action: 'UPDATE',
        entity: 'StorePrintSettings',
        entityId: settings.id,
        metadata: { ...input },
      },
      tx,
    );
    return settings;
  });
  return toSettingsDto(saved, now);
}

/** Define qual computador imprime sozinho. O anterior para na próxima consulta. */
export async function setPrintStation(
  scope: StoreScope & { userId: string },
  input: PrintStationInput,
): Promise<PrintSettingsDTO> {
  const now = new Date();
  const station = {
    stationId: input.stationId,
    stationName: input.name,
    stationSeenAt: now,
    updatedById: scope.userId,
  };
  const saved = await getDb().$transaction(async (tx) => {
    const settings = await tx.storePrintSettings.upsert({
      where: { storeId_tenantId: { storeId: scope.storeId, tenantId: scope.tenantId } },
      create: { tenantId: scope.tenantId, storeId: scope.storeId, ...station },
      update: station,
    });
    await auditRepo.createAuditLog(
      {
        tenantId: scope.tenantId,
        storeId: scope.storeId,
        userId: scope.userId,
        action: 'UPDATE',
        entity: 'StorePrintStation',
        entityId: settings.id,
        metadata: { name: input.name },
      },
      tx,
    );
    return settings;
  });
  return toSettingsDto(saved, now);
}

/** Pedidos aceitos e já na hora de imprimir em que falta alguma via, do mais antigo ao mais novo. */
async function findOrdersMissingCopies(
  scope: StoreScope,
  settings: StorePrintSettings,
  now: Date,
  windowMinutes: number,
) {
  if (!settings.autoPrintSince) return [];
  const windowStart = minutesBefore(now, windowMinutes);
  const since = settings.autoPrintSince > windowStart ? settings.autoPrintSince : windowStart;
  const lead = SCHEDULED_ORDER_RELEASE_LEAD_MINUTES;
  const missing: Prisma.OrderWhereInput[] = [];
  if (settings.kitchenCopy) missing.push({ printJobs: { none: { copy: 'KITCHEN' } } });
  if (settings.courierCopy) {
    missing.push({ modality: 'DELIVERY', printJobs: { none: { copy: 'COURIER' } } });
  }
  const orders = await getDb().order.findMany({
    where: {
      tenantId: scope.tenantId,
      storeId: scope.storeId,
      status: { in: [...AUTO_PRINT_STATUSES] },
      acceptedAt: { not: null },
      AND: [
        { OR: missing },
        {
          OR: [
            { status: { not: 'CONFIRMED' } },
            { scheduledFor: null },
            { scheduledFor: { lte: minutesBefore(now, -lead) } },
          ],
        },
        {
          OR: [
            { acceptedAt: { gte: since } },
            { scheduledFor: { gte: minutesBefore(since, -lead) } },
          ],
        },
      ],
    },
    orderBy: [{ acceptedAt: 'asc' }, { id: 'asc' }],
    take: CANDIDATE_LIMIT,
    select: {
      id: true,
      orderNumber: true,
      status: true,
      modality: true,
      acceptedAt: true,
      preparingAt: true,
      scheduledFor: true,
      printJobs: { select: { copy: true } },
    },
  });
  return orders.flatMap((order) => {
    const timing = autoPrintTiming(order, since, now);
    const copies = missingPrintCopies(
      settings,
      order.modality,
      order.printJobs.map((job) => job.copy),
    );
    return timing && copies.length
      ? [{ id: order.id, orderNumber: order.orderNumber, timing, copies }]
      : [];
  });
}

/** Pedidos cancelados depois de impressos e cuja cozinha ainda não recebeu o papel de cancelado. */
async function findCancellationsToPrint(
  scope: StoreScope,
  settings: StorePrintSettings,
  now: Date,
  windowMinutes: number,
) {
  if (!settings.autoPrintSince) return [];
  const windowStart = minutesBefore(now, windowMinutes);
  return getDb().order.findMany({
    where: {
      tenantId: scope.tenantId,
      storeId: scope.storeId,
      status: 'CANCELLED',
      cancelledAt: {
        gte: settings.autoPrintSince > windowStart ? settings.autoPrintSince : windowStart,
      },
      AND: [
        {
          printJobs: {
            some: { copy: { in: ['KITCHEN', 'COURIER'] }, printCount: { gt: 0 } },
          },
        },
        { printJobs: { none: { copy: 'CANCELLATION' } } },
      ],
    },
    orderBy: [{ cancelledAt: 'asc' }, { id: 'asc' }],
    take: CANDIDATE_LIMIT,
    select: { id: true, orderNumber: true, cancelledAt: true },
  });
}

/**
 * Item de mesa cancelado depois de impresso: a cozinha recebe um papel só com ele.
 * A reserva é a própria marca no cancelamento, então cada item sai uma vez.
 */
async function claimCancelledItems(
  context: OrderTicketContext,
  settings: StorePrintSettings,
  now: Date,
) {
  if (!settings.autoPrintSince || !settings.kitchenCopy) return null;
  const windowStart = minutesBefore(now, AUTO_PRINT_BACKLOG_MINUTES);
  const pending = await getDb().orderItemCancellation.findMany({
    where: {
      tenantId: context.tenantId,
      storeId: context.storeId,
      printClaimedAt: null,
      cancelledAt: {
        gte: settings.autoPrintSince > windowStart ? settings.autoPrintSince : windowStart,
      },
      order: {
        // Pedido inteiro cancelado já tem o próprio aviso.
        status: { not: 'CANCELLED' },
        printJobs: { some: { copy: 'KITCHEN', printCount: { gt: 0 } } },
      },
    },
    orderBy: [{ cancelledAt: 'asc' }, { id: 'asc' }],
    take: CANDIDATE_LIMIT,
  });
  const first = pending[0];
  if (!first) return null;
  const claimed = await getDb().orderItemCancellation.updateManyAndReturn({
    where: {
      id: { in: pending.filter((item) => item.orderId === first.orderId).map((item) => item.id) },
      printClaimedAt: null,
    },
    data: { printClaimedAt: now },
    select: { id: true, productName: true, quantity: true, notes: true },
  });
  if (!claimed.length) return null;
  return {
    ...(await getOrderTicket(context, first.orderId)),
    partialCancellation: true as const,
    items: claimed.map((item) => ({
      id: item.id,
      name: item.productName,
      quantity: item.quantity,
      notes: item.notes,
      combo: null,
      options: [],
    })),
  };
}

/** Reserva vias. A chave única (pedido + via) garante que só um consegue cada uma. */
async function reserveCopies(
  scope: StoreScope,
  orderId: string,
  copies: OrderPrintCopy[],
  data: Pick<
    Prisma.OrderPrintJobCreateManyInput,
    'status' | 'stationId' | 'printedAt' | 'printCount'
  >,
) {
  const created = await getDb().orderPrintJob.createManyAndReturn({
    data: copies.map((copy) => ({
      tenantId: scope.tenantId,
      storeId: scope.storeId,
      orderId,
      copy,
      ...data,
    })),
    skipDuplicates: true,
    select: { copy: true },
  });
  return copies.filter((copy) => created.some((job) => job.copy === copy));
}

/** Registra uma impressão feita por alguém e devolve as vias que já tinham saído antes. */
async function recordPrint(
  scope: StoreScope,
  orderId: string,
  copies: OrderPrintCopy[],
): Promise<OrderPrintCopy[]> {
  const printed = { status: 'PRINTED' as const, printedAt: new Date() };
  const first = await reserveCopies(scope, orderId, copies, printed);
  const existing = copies.filter((copy) => !first.includes(copy));
  if (!existing.length) return [];
  const jobs = await getDb().orderPrintJob.updateManyAndReturn({
    where: {
      tenantId: scope.tenantId,
      storeId: scope.storeId,
      orderId,
      copy: { in: existing },
    },
    data: { ...printed, printCount: { increment: 1 } },
    select: { copy: true, printCount: true },
  });
  return jobs.filter((job) => job.printCount > 1).map((job) => job.copy);
}

/** Botão Imprimir: sempre sai, mas a segunda cópia vai marcada como reimpressão. */
export async function printManually(
  context: OrderTicketContext,
  input: { orderId: string; copies: OrderPrintCopy[] },
): Promise<ManualPrintDTO> {
  const ticket = await getOrderTicket(context, input.orderId);
  const recorded = input.copies.filter((copy) => {
    if (copy === 'CANCELLATION') return ticket.status === 'CANCELLED';
    if (copy === 'COURIER' && !ticket.delivery) return false;
    return RECORDED_STATUSES.includes(ticket.status);
  });
  return {
    ticket,
    reprints: recorded.length ? await recordPrint(context, ticket.id, recorded) : [],
  };
}

/** Entrega ao computador escolhido o próximo pedido a imprimir, um por vez. */
export async function claimNextPrint(
  context: OrderTicketContext & { autoPrintIncluded: boolean },
  stationId: string,
): Promise<ClaimPrintResult> {
  if (!context.autoPrintIncluded) return { state: 'PAUSED' };
  const settings = await findSettings(context);
  if (!settings || settings.stationId !== stationId) return { state: 'NOT_STATION' };

  const now = new Date();
  if (
    !settings.stationSeenAt ||
    settings.stationSeenAt < minutesBefore(now, STATION_HEARTBEAT_MINUTES)
  ) {
    await getDb().storePrintSettings.updateMany({
      where: { id: settings.id, stationId },
      data: { stationSeenAt: now },
    });
  }
  if (!settings.autoPrintEnabled) return { state: 'PAUSED' };

  const cancelledItems = await claimCancelledItems(context, settings, now);
  if (cancelledItems) {
    return {
      state: 'PRINT',
      copies: ['CANCELLATION'],
      paperWidth: paperWidth(settings),
      ticket: cancelledItems,
    };
  }

  const [cancellations, orders] = await Promise.all([
    findCancellationsToPrint(context, settings, now, AUTO_PRINT_BACKLOG_MINUTES),
    findOrdersMissingCopies(context, settings, now, AUTO_PRINT_BACKLOG_MINUTES),
  ]);
  // Cancelamento passa na frente: cada minuto é comida sendo feita à toa.
  const queue: Array<{ id: string; copies: OrderPrintCopy[] }> = [
    ...cancellations.map((order) => ({
      id: order.id,
      copies: ['CANCELLATION' as OrderPrintCopy],
    })),
    ...orders.filter((order) => order.timing === 'NOW'),
  ];
  for (const order of queue) {
    const copies = await reserveCopies(context, order.id, order.copies, {
      status: 'CLAIMED',
      stationId,
    });
    if (!copies.length) continue;
    return {
      state: 'PRINT',
      copies,
      paperWidth: paperWidth(settings),
      ticket: await getOrderTicket(context, order.id),
    };
  }
  return { state: 'IDLE' };
}

export async function finishPrint(
  scope: StoreScope,
  input: { stationId: string; orderId: string; copy: OrderPrintCopy; printed: boolean },
) {
  await getDb().orderPrintJob.updateMany({
    where: {
      tenantId: scope.tenantId,
      storeId: scope.storeId,
      orderId: input.orderId,
      copy: input.copy,
      stationId: input.stationId,
      status: { in: ['CLAIMED', 'FAILED'] },
    },
    data: input.printed ? { status: 'PRINTED', printedAt: new Date() } : { status: 'FAILED' },
  });
  return { saved: true as const };
}

/**
 * O PDV também imprime a comanda sozinho. Antes disso ele reserva a via da
 * cozinha, para o computador da impressão automática não repetir o papel.
 */
export async function reservePosTicket(
  scope: StoreScope & { autoPrintIncluded: boolean },
  input: { orderId: string; manual: boolean },
): Promise<PosTicketReservation> {
  const [settings, order] = await Promise.all([
    scope.autoPrintIncluded ? findSettings(scope) : null,
    getDb().order.findFirst({
      where: { id: input.orderId, tenantId: scope.tenantId, storeId: scope.storeId },
      select: { id: true },
    }),
  ]);
  if (!order) throw new NotFoundError('Pedido');
  // Só a impressão automática disputa a via; sem ela, o PDV sempre imprime.
  if (!input.manual && settings?.autoPrintEnabled && settings.kitchenCopy) {
    const reserved = await reserveCopies(scope, order.id, ['KITCHEN'], {
      status: 'PRINTED',
      printedAt: new Date(),
    });
    return { print: reserved.length > 0, reprint: false };
  }
  const reprints = await recordPrint(scope, order.id, ['KITCHEN']);
  return { print: true, reprint: reprints.length > 0 };
}

/** Pedidos que pedem um olhar: não saíram ou ninguém confirmou que saíram. */
export async function getPrintAlerts(
  scope: StoreScope & { autoPrintIncluded: boolean },
): Promise<PrintAlertsDTO> {
  const off: PrintAlertsDTO = { enabled: false, stationProblem: null, items: [] };
  if (!scope.autoPrintIncluded) return off;
  const settings = await findSettings(scope);
  if (!settings?.autoPrintEnabled) return off;

  const now = new Date();
  const [unconfirmed, missing, cancellations] = await Promise.all([
    getDb().orderPrintJob.findMany({
      where: {
        tenantId: scope.tenantId,
        storeId: scope.storeId,
        claimedAt: { gte: minutesBefore(now, ALERT_WINDOW_MINUTES) },
        AND: [
          {
            OR: [
              {
                copy: { not: 'CANCELLATION' },
                order: { status: { in: [...AUTO_PRINT_STATUSES] } },
              },
              {
                copy: 'CANCELLATION',
                claimedAt: { gte: minutesBefore(now, CANCELLATION_ALERT_MINUTES) },
              },
            ],
          },
          {
            OR: [
              { status: 'FAILED' },
              {
                status: 'CLAIMED',
                claimedAt: { lt: minutesBefore(now, PRINT_CONFIRMATION_MINUTES) },
              },
            ],
          },
        ],
      },
      orderBy: [{ claimedAt: 'asc' }, { id: 'asc' }],
      take: CANDIDATE_LIMIT,
      select: { copy: true, orderId: true, order: { select: { orderNumber: true } } },
    }),
    findOrdersMissingCopies(scope, settings, now, ALERT_WINDOW_MINUTES),
    findCancellationsToPrint(scope, settings, now, CANCELLATION_ALERT_MINUTES),
  ]);

  const items = new Map<string, PrintAlertsDTO['items'][number]>();
  for (const job of unconfirmed) {
    const item = items.get(job.orderId);
    if (item) item.copies.push(job.copy);
    else {
      items.set(job.orderId, {
        orderId: job.orderId,
        orderNumber: job.order.orderNumber,
        copies: [job.copy],
        reason: 'UNCONFIRMED',
      });
    }
  }
  for (const order of missing) {
    if (order.timing !== 'LATE') continue;
    const item = items.get(order.id);
    if (item) item.copies.push(...order.copies);
    else {
      items.set(order.id, {
        orderId: order.id,
        orderNumber: order.orderNumber,
        copies: order.copies,
        reason: 'NOT_PRINTED',
      });
    }
  }
  const lateBefore = minutesBefore(now, AUTO_PRINT_BACKLOG_MINUTES);
  for (const order of cancellations) {
    if (!order.cancelledAt || order.cancelledAt >= lateBefore) continue;
    items.set(order.id, {
      orderId: order.id,
      orderNumber: order.orderNumber,
      copies: ['CANCELLATION'],
      reason: 'NOT_PRINTED',
    });
  }
  return {
    enabled: true,
    stationProblem:
      settings.stationId && stationOnline(settings, now) ? null : { name: settings.stationName },
    items: [...items.values()].sort((left, right) => left.orderNumber - right.orderNumber),
  };
}

/** A equipe disse que não precisa: o aviso some e nada sai sozinho. */
export async function dismissPrintAlert(
  scope: StoreScope,
  input: { orderId: string; copies: OrderPrintCopy[] },
) {
  const order = await getDb().order.findFirst({
    where: { id: input.orderId, tenantId: scope.tenantId, storeId: scope.storeId },
    select: { id: true },
  });
  if (!order) throw new NotFoundError('Pedido');
  await getDb().orderPrintJob.updateMany({
    where: {
      tenantId: scope.tenantId,
      storeId: scope.storeId,
      orderId: order.id,
      copy: { in: input.copies },
      status: { in: ['CLAIMED', 'FAILED'] },
    },
    data: { status: 'DISMISSED' },
  });
  await reserveCopies(scope, order.id, input.copies, { status: 'DISMISSED', printCount: 0 });
  return { dismissed: true as const };
}
