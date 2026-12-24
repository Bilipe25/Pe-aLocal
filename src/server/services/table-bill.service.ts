import 'server-only';

import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';

import { triggerDiningRoomUpdated, triggerPaymentUpdated } from '@/lib/pusher/server';
import {
  registerTablePaymentSchema,
  requestTableBillSchema,
  tablePaymentSchema,
  updateTableBillSchema,
  type RegisterTablePaymentInput,
  type RequestTableBillInput,
  type TablePaymentInput,
  type UpdateTableBillInput,
} from '@/schemas/table-bill';
import { requireTenantStoreAccess } from '@/server/auth';
import { getDb } from '@/server/database/client';
import {
  AuthorizationError,
  BusinessRuleError,
  ConflictError,
  NotFoundError,
} from '@/server/errors';
import { hasTenantPermission, Permission } from '@/server/permissions';
import * as auditRepo from '@/server/repositories/audit-log.repository';
import type { TableBillDto } from '@/types/table-bill';

import {
  mergedSessionMessage,
  parseDiningInput,
  runSerializableDiningOperation,
} from './dining-table-session.service';
import { dispatchCommittedOrderEvents } from './order-event-dispatch.service';
import type { OrderMutationResult } from './order-mutation.types';
import {
  findBillSession,
  receiveBlockedReason,
  sessionBill,
  sessionServiceFee,
  settleTableOrders,
  tablePaymentMethods,
  toTableBillDto,
  type BillSession,
  type TableActor,
} from './table-bill-core';

/**
 * Quem mexe na conta. O caixa confirma o que recebe; o garçom só recebe se a
 * loja ligar, e o Pix que ele mostra fica aguardando o caixa.
 */
export interface BillActor extends TableActor {
  role: 'CASHIER' | 'WAITER';
}

const BILL_CHANGED = 'A conta mudou. Confira o novo valor e tente de novo.';

export async function requireCashier(storeId: string): Promise<BillActor> {
  const { session, store } = await requireTenantStoreAccess(
    storeId,
    Permission.OPERATE_DINING_ROOM,
  );
  if (!hasTenantPermission(session, Permission.CONFIRM_MANUAL_PAYMENT)) {
    throw new AuthorizationError('Seu perfil não possui permissão para receber pagamentos.');
  }
  return {
    tenantId: session.tenantId,
    storeId: store.id,
    userId: session.userId,
    userName: session.name,
    role: 'CASHIER',
  };
}

function capabilities(actor: BillActor, session: BillSession) {
  return {
    canReceive:
      actor.role === 'CASHIER' || session.store.settings?.waiterCanReceivePayments === true,
    canConfirmPix: actor.role === 'CASHIER',
  };
}

function assertCanReceive(actor: BillActor, session: BillSession) {
  if (!capabilities(actor, session).canReceive) {
    throw new AuthorizationError(
      'Nesta loja o caixa recebe os pagamentos. Envie a conta para o caixa.',
    );
  }
}

export async function getTableBill(actor: BillActor, sessionId: string): Promise<TableBillDto> {
  const session = await findBillSession(getDb(), actor, sessionId);
  if (!session) throw new NotFoundError('Atendimento da mesa');
  if (session.status !== 'OPEN') throw new BusinessRuleError('Este atendimento já foi encerrado.');
  return toTableBillDto(session, capabilities(actor, session));
}

/** Uma alteração por vez em cada conta; devolve a conta já atualizada. */
async function changeBill(
  actor: BillActor,
  sessionId: string,
  change: (
    tx: Prisma.TransactionClient,
    session: BillSession,
  ) => Promise<OrderMutationResult[] | void>,
): Promise<TableBillDto> {
  const result = await runSerializableDiningOperation(async (tx) => {
    await tx.$executeRaw`SELECT "id" FROM "dining_table_sessions" WHERE "id" = ${sessionId} FOR UPDATE`;
    const session = await findBillSession(tx, actor, sessionId);
    if (!session) throw new NotFoundError('Atendimento da mesa');
    if (session.status !== 'OPEN') {
      throw new BusinessRuleError('Este atendimento já foi encerrado.');
    }
    if (session.mergedIntoSessionId) {
      const root = await tx.diningTableSession.findUniqueOrThrow({
        where: { id: session.mergedIntoSessionId },
        select: { diningTable: { select: { label: true } } },
      });
      throw new BusinessRuleError(mergedSessionMessage(root.diningTable.label));
    }
    const payments = (await change(tx, session)) ?? [];
    const updated = await findBillSession(tx, actor, sessionId);
    return { session: updated!, payments };
  });
  await publishBillChange(actor.storeId, result.session, result.payments);
  return toTableBillDto(result.session, capabilities(actor, result.session));
}

async function publishBillChange(
  storeId: string,
  session: BillSession,
  payments: OrderMutationResult[],
) {
  if (payments.length > 0) {
    await dispatchCommittedOrderEvents({
      eventIds: payments.flatMap((payment) => payment.outboxEventIds),
      publishDirect: async () => {
        await Promise.all(
          payments.map((payment) =>
            triggerPaymentUpdated(storeId, payment.orderId, payment.paymentStatus),
          ),
        );
      },
    });
  }
  await triggerDiningRoomUpdated(storeId, {
    tableId: session.diningTableId,
    sessionId: session.id,
    reason: 'UPDATED',
    version: session.version,
  }).catch(() => undefined);
}

function audit(
  tx: Prisma.TransactionClient,
  actor: TableActor,
  action: Parameters<typeof auditRepo.createAuditLog>[0]['action'],
  sessionId: string,
  metadata: Prisma.InputJsonObject,
) {
  return auditRepo.createAuditLog(
    {
      tenantId: actor.tenantId,
      storeId: actor.storeId,
      userId: actor.userId,
      action,
      entity: 'DiningTableSession',
      entityId: sessionId,
      metadata,
    },
    tx,
  );
}

/** Ninguém que já pagou some da divisão. */
function assertPeople(session: BillSession, people: number) {
  const highest = Math.max(0, ...session.payments.map((payment) => payment.personNumber));
  if (people < highest) {
    throw new BusinessRuleError(
      `A pessoa ${highest} já tem pagamento. Divida por pelo menos ${highest}.`,
    );
  }
}

/** A taxa fica fixa quando a conta começa a ser fechada, mesmo se a loja mudar depois. */
function frozenFee(session: BillSession) {
  return sessionServiceFee(
    { serviceFeeBasisPoints: session.serviceFeeBasisPoints, serviceFeeWaivedAt: null },
    session.store.settings,
  );
}

export async function updateTableBill(actor: BillActor, rawInput: UpdateTableBillInput) {
  const input = parseDiningInput(updateTableBillSchema.safeParse(rawInput));
  return changeBill(actor, input.sessionId, async (tx, session) => {
    if (input.people !== undefined) assertPeople(session, input.people);
    const waived = session.serviceFeeWaivedAt !== null;
    const feeChanged = input.waiveFee !== undefined && input.waiveFee !== waived;
    if (feeChanged && input.waiveFee) {
      const next = sessionBill(session, { people: input.people, waived: true });
      if (next.receivedCents + next.waitingCents > next.totalCents) {
        throw new BusinessRuleError(
          'O valor já recebido inclui a taxa. Cancele um pagamento antes de retirar a taxa.',
        );
      }
    }
    await tx.diningTableSession.update({
      where: { id: session.id },
      data: {
        ...(input.people === undefined ? {} : { splitCount: input.people }),
        ...(feeChanged
          ? {
              serviceFeeWaivedAt: input.waiveFee ? new Date() : null,
              serviceFeeWaivedById: input.waiveFee ? actor.userId : null,
            }
          : {}),
        version: { increment: 1 },
      },
    });
    if (!feeChanged) return;
    await audit(tx, actor, 'DINING_SERVICE_FEE_CHANGED', session.id, {
      waived: input.waiveFee!,
      basisPoints: frozenFee(session),
    });
    // Sem a taxa, o que já foi pago pode ter quitado a conta.
    return settleTableOrders(tx, actor, session.id);
  });
}

/** "Enviar conta para o caixa": a mesa passa a "Conta" no Salão e no PDV. */
export async function requestTableBill(actor: BillActor, rawInput: RequestTableBillInput) {
  const input = parseDiningInput(requestTableBillSchema.safeParse(rawInput));
  return changeBill(actor, input.sessionId, async (tx, session) => {
    if (session.serviceRequests.some((request) => request.type === 'BILL')) return;
    const bill = sessionBill(session, { people: input.people });
    if (bill.totalCents !== input.expectedTotalCents) throw new ConflictError(BILL_CHANGED);
    if (bill.totalCents === 0) throw new BusinessRuleError('Esta mesa ainda não tem consumo.');
    if (bill.settled) throw new BusinessRuleError('Esta conta já está paga.');
    if (input.people !== undefined) assertPeople(session, input.people);
    await tx.diningTableServiceRequest.create({
      data: {
        tenantId: actor.tenantId,
        storeId: actor.storeId,
        diningTableSessionId: session.id,
        type: 'BILL',
        idempotencyKey: randomUUID(),
        requestedById: actor.userId,
      },
    });
    await tx.diningTableSession.update({
      where: { id: session.id },
      data: {
        serviceFeeBasisPoints: frozenFee(session),
        ...(input.people === undefined ? {} : { splitCount: input.people }),
        version: { increment: 1 },
      },
    });
    await audit(tx, actor, 'DINING_BILL_REQUESTED', session.id, { totalCents: bill.totalCents });
  });
}

export async function registerTablePayment(actor: BillActor, rawInput: RegisterTablePaymentInput) {
  const input = parseDiningInput(registerTablePaymentSchema.safeParse(rawInput));
  return changeBill(actor, input.sessionId, async (tx, session) => {
    assertCanReceive(actor, session);
    const replay = await tx.diningSessionPayment.findUnique({
      where: {
        diningTableSessionId_idempotencyKey: {
          diningTableSessionId: session.id,
          idempotencyKey: input.idempotencyKey,
        },
      },
      select: { id: true },
    });
    // Toque duplo ou resposta perdida: o pagamento já está gravado.
    if (replay) return;

    const blocked = receiveBlockedReason(session);
    if (blocked) throw new BusinessRuleError(blocked);
    if (!tablePaymentMethods(session.store.settings).includes(input.method)) {
      throw new BusinessRuleError('A loja não aceita esta forma de pagamento.');
    }
    assertPeople(session, input.people);
    const bill = sessionBill(session, { people: input.people });
    const share = bill.shares.find((item) => item.personNumber === input.personNumber);
    if (bill.totalCents !== input.expectedTotalCents) throw new ConflictError(BILL_CHANGED);
    if (!share || share.status !== 'OPEN') {
      throw new ConflictError(`A pessoa ${input.personNumber} já tem pagamento registrado.`);
    }
    if (share.amountCents !== input.expectedAmountCents) throw new ConflictError(BILL_CHANGED);

    const confirmed = actor.role === 'CASHIER' || input.method !== 'PIX';
    const payment = await tx.diningSessionPayment.create({
      data: {
        tenantId: actor.tenantId,
        storeId: actor.storeId,
        diningTableSessionId: session.id,
        personNumber: input.personNumber,
        method: input.method,
        amountCents: share.amountCents,
        status: confirmed ? 'CONFIRMED' : 'PENDING',
        idempotencyKey: input.idempotencyKey,
        createdById: actor.userId,
        ...(confirmed ? { confirmedById: actor.userId, confirmedAt: new Date() } : {}),
      },
      select: { id: true },
    });
    await tx.diningTableSession.update({
      where: { id: session.id },
      data: {
        splitCount: bill.people,
        serviceFeeBasisPoints: frozenFee(session),
        version: { increment: 1 },
      },
    });
    await audit(tx, actor, 'DINING_PAYMENT_REGISTERED', session.id, {
      paymentId: payment.id,
      personNumber: input.personNumber,
      method: input.method,
      amountCents: share.amountCents,
      confirmed,
    });
    return settleTableOrders(tx, actor, session.id);
  });
}

/** Só o caixa confirma o Pix, depois de ver o valor na conta da loja. */
export async function confirmTablePayment(actor: BillActor, rawInput: TablePaymentInput) {
  const input = parseDiningInput(tablePaymentSchema.safeParse(rawInput));
  if (actor.role !== 'CASHIER') {
    throw new AuthorizationError('Só o caixa pode confirmar o Pix.');
  }
  return changeBill(actor, input.sessionId, async (tx, session) => {
    const payment = await tx.diningSessionPayment.findFirst({
      where: { id: input.paymentId, diningTableSessionId: session.id },
    });
    if (!payment) throw new NotFoundError('Pagamento');
    if (payment.status === 'CONFIRMED') return;
    if (payment.status === 'CANCELLED') throw new ConflictError('Este pagamento foi cancelado.');
    await tx.diningSessionPayment.update({
      where: { id: payment.id },
      data: { status: 'CONFIRMED', confirmedById: actor.userId, confirmedAt: new Date() },
    });
    await tx.diningTableSession.update({
      where: { id: session.id },
      data: { version: { increment: 1 } },
    });
    await audit(tx, actor, 'PAYMENT_CONFIRMED', session.id, {
      paymentId: payment.id,
      personNumber: payment.personNumber,
      method: payment.method,
      amountCents: payment.amountCents,
    });
    return settleTableOrders(tx, actor, session.id);
  });
}

export async function cancelTablePayment(actor: BillActor, rawInput: TablePaymentInput) {
  const input = parseDiningInput(tablePaymentSchema.safeParse(rawInput));
  return changeBill(actor, input.sessionId, async (tx, session) => {
    const payment = await tx.diningSessionPayment.findFirst({
      where: { id: input.paymentId, diningTableSessionId: session.id },
    });
    if (!payment) throw new NotFoundError('Pagamento');
    if (payment.status === 'CANCELLED') return;
    if (
      actor.role === 'WAITER' &&
      (payment.status !== 'PENDING' || payment.createdById !== actor.userId)
    ) {
      throw new AuthorizationError('Peça ao caixa para cancelar este pagamento.');
    }
    if (payment.status === 'CONFIRMED' && session.splitSettledCents > 0) {
      throw new BusinessRuleError(
        'Os pedidos desta mesa já foram marcados como pagos. Use o reembolso na Central de pedidos.',
      );
    }
    await tx.diningSessionPayment.update({
      where: { id: payment.id },
      data: { status: 'CANCELLED', cancelledById: actor.userId, cancelledAt: new Date() },
    });
    await tx.diningTableSession.update({
      where: { id: session.id },
      data: { version: { increment: 1 } },
    });
    await audit(tx, actor, 'DINING_PAYMENT_CANCELLED', session.id, {
      paymentId: payment.id,
      personNumber: payment.personNumber,
      method: payment.method,
      amountCents: payment.amountCents,
      previousStatus: payment.status,
    });
  });
}
