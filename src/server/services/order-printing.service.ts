import 'server-only';

import type { OrderPrintCopy, Prisma, StorePrintSettings } from '@prisma/client';

import {
  AUTO_PRINT_BACKLOG_MINUTES,
  AUTO_PRINT_STATUSES,
  autoPrintTiming,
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
import type { ClaimPrintResult, PrintAlertsDTO, PrintSettingsDTO } from '@/types/order-printing';

import { getOrderTicket, type OrderTicketContext } from './order-ticket.service';

interface StoreScope {
  tenantId: string;
  storeId: string;
}

const CANDIDATE_LIMIT = 50;
const ALERT_WINDOW_MINUTES = 24 * 60;
/** O sinal do computador não precisa ser gravado a cada consulta. */
const STATION_HEARTBEAT_MINUTES = 1;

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

/** Reserva vias. A chave única (pedido + via) garante que só um consegue cada uma. */
async function reserveCopies(
  scope: StoreScope,
  orderId: string,
  copies: OrderPrintCopy[],
  data: Pick<Prisma.OrderPrintJobCreateManyInput, 'status' | 'stationId' | 'printedAt'>,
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

  const orders = await findOrdersMissingCopies(context, settings, now, AUTO_PRINT_BACKLOG_MINUTES);
  for (const order of orders) {
    if (order.timing !== 'NOW') continue;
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
  orderId: string,
): Promise<{ print: boolean }> {
  if (!scope.autoPrintIncluded) return { print: true };
  const settings = await findSettings(scope);
  if (!settings?.autoPrintEnabled || !settings.kitchenCopy) return { print: true };
  const order = await getDb().order.findFirst({
    where: { id: orderId, tenantId: scope.tenantId, storeId: scope.storeId },
    select: { id: true },
  });
  if (!order) throw new NotFoundError('Pedido');
  const reserved = await reserveCopies(scope, orderId, ['KITCHEN'], {
    status: 'PRINTED',
    printedAt: new Date(),
  });
  return { print: reserved.length > 0 };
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
  const [unconfirmed, missing] = await Promise.all([
    getDb().orderPrintJob.findMany({
      where: {
        tenantId: scope.tenantId,
        storeId: scope.storeId,
        claimedAt: { gte: minutesBefore(now, ALERT_WINDOW_MINUTES) },
        order: { status: { in: [...AUTO_PRINT_STATUSES] } },
        OR: [
          { status: 'FAILED' },
          {
            status: 'CLAIMED',
            claimedAt: { lt: minutesBefore(now, PRINT_CONFIRMATION_MINUTES) },
          },
        ],
      },
      orderBy: [{ claimedAt: 'asc' }, { id: 'asc' }],
      take: CANDIDATE_LIMIT,
      select: { copy: true, orderId: true, order: { select: { orderNumber: true } } },
    }),
    findOrdersMissingCopies(scope, settings, now, ALERT_WINDOW_MINUTES),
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
  return {
    enabled: true,
    stationProblem:
      settings.stationId && stationOnline(settings, now) ? null : { name: settings.stationName },
    items: [...items.values()].sort((left, right) => left.orderNumber - right.orderNumber),
  };
}

/** A equipe reimprimiu ou disse que não precisa: o aviso some e nada sai de novo. */
export async function resolvePrintAlert(
  scope: StoreScope,
  input: { orderId: string; copies: OrderPrintCopy[]; printed: boolean },
) {
  const order = await getDb().order.findFirst({
    where: { id: input.orderId, tenantId: scope.tenantId, storeId: scope.storeId },
    select: { id: true },
  });
  if (!order) throw new NotFoundError('Pedido');
  const outcome = input.printed
    ? { status: 'PRINTED' as const, printedAt: new Date() }
    : { status: 'DISMISSED' as const };
  await getDb().orderPrintJob.updateMany({
    where: {
      tenantId: scope.tenantId,
      storeId: scope.storeId,
      orderId: order.id,
      copy: { in: input.copies },
      status: { in: ['CLAIMED', 'FAILED'] },
    },
    data: outcome,
  });
  await reserveCopies(scope, order.id, input.copies, outcome);
  return { resolved: true as const };
}
