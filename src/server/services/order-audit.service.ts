import 'server-only';

import type {
  AuditAction,
  OrderChangeSource,
  OrderCancellationReasonCode,
  OrderStatus,
  PaymentStatus,
  Prisma,
} from '@prisma/client';

import * as auditRepo from '@/server/repositories/audit-log.repository';
import type { OrderMutationContext } from './order-mutation.types';

type OrderAuditContext = Pick<OrderMutationContext, 'tenantId' | 'storeId' | 'userId'>;

interface PaymentAuditContext {
  tenantId: string;
  storeId: string;
  userId: string | null;
}

export async function writeOrderStatusAudit(
  tx: Prisma.TransactionClient,
  context: OrderAuditContext,
  data: {
    orderId: string;
    action: AuditAction;
    previousStatus: OrderStatus;
    nextStatus: OrderStatus;
    previousVersion: number;
    nextVersion: number;
    reasonCode?: OrderCancellationReasonCode;
    hasNote?: boolean;
    revertedHistoryId?: string;
  },
): Promise<string> {
  const audit = await auditRepo.createAuditLog(
    {
      tenantId: context.tenantId,
      storeId: context.storeId,
      userId: context.userId,
      action: data.action,
      entity: 'Order',
      entityId: data.orderId,
      metadata: {
        source: 'DASHBOARD',
        previousStatus: data.previousStatus,
        nextStatus: data.nextStatus,
        previousVersion: data.previousVersion,
        nextVersion: data.nextVersion,
        ...(data.reasonCode ? { reasonCode: data.reasonCode } : {}),
        ...(data.hasNote !== undefined ? { hasNote: data.hasNote } : {}),
        ...(data.revertedHistoryId ? { revertedHistoryId: data.revertedHistoryId } : {}),
      },
    },
    tx,
  );
  return audit.id;
}

export async function writePaymentAudit(
  tx: Prisma.TransactionClient,
  context: PaymentAuditContext,
  data: {
    orderId: string;
    paymentId: string;
    action: AuditAction;
    previousStatus: PaymentStatus;
    nextStatus: PaymentStatus;
    previousVersion: number;
    nextVersion: number;
    source?: OrderChangeSource;
    reasonCode?: string;
    hasNote?: boolean;
    /** Só quando a forma recebida foi outra. */
    methodChange?: { from: string; to: string };
  },
): Promise<string> {
  const audit = await auditRepo.createAuditLog(
    {
      tenantId: context.tenantId,
      storeId: context.storeId,
      userId: context.userId,
      action: data.action,
      entity: 'Payment',
      entityId: data.paymentId,
      metadata: {
        orderId: data.orderId,
        source: data.source ?? 'DASHBOARD',
        previousStatus: data.previousStatus,
        nextStatus: data.nextStatus,
        previousOrderVersion: data.previousVersion,
        nextOrderVersion: data.nextVersion,
        ...(data.reasonCode ? { reasonCode: data.reasonCode } : {}),
        ...(data.hasNote !== undefined ? { hasNote: data.hasNote } : {}),
        ...(data.methodChange
          ? { previousMethod: data.methodChange.from, nextMethod: data.methodChange.to }
          : {}),
      },
    },
    tx,
  );
  return audit.id;
}

export async function writeOrderCreatedAudit(
  tx: Prisma.TransactionClient,
  data: {
    tenantId: string;
    storeId: string;
    orderId: string;
    orderNumber: number;
    status?: OrderStatus;
    userId?: string | null;
    source?: OrderChangeSource;
    origin?: 'STOREFRONT' | 'DINE_IN_QR' | 'POS';
  },
): Promise<string> {
  const audit = await auditRepo.createAuditLog(
    {
      tenantId: data.tenantId,
      storeId: data.storeId,
      userId: data.userId ?? null,
      action: data.status === 'AWAITING_PAYMENT' ? 'CREATE' : 'ORDER_CREATED',
      entity: 'Order',
      entityId: data.orderId,
      metadata: {
        source: data.source ?? 'CUSTOMER',
        ...(data.origin ? { origin: data.origin } : {}),
        lifecycle:
          data.status === 'AWAITING_PAYMENT'
            ? 'AWAITING_PROVIDER_PAYMENT'
            : 'ACTIONABLE_ORDER_CREATED',
        orderNumber: data.orderNumber,
        previousStatus: null,
        nextStatus: data.status ?? 'PENDING',
        previousVersion: null,
        nextVersion: 0,
      },
    },
    tx,
  );
  return audit.id;
}

export async function writeOrderInternalNoteAudit(
  tx: Prisma.TransactionClient,
  context: OrderAuditContext,
  data: {
    orderId: string;
    noteId: string;
    bodyLength: number;
    previousVersion: number;
    nextVersion: number;
  },
): Promise<string> {
  const audit = await auditRepo.createAuditLog(
    {
      tenantId: context.tenantId,
      storeId: context.storeId,
      userId: context.userId,
      action: 'ORDER_INTERNAL_NOTE_ADDED',
      entity: 'OrderInternalNote',
      entityId: data.noteId,
      metadata: {
        orderId: data.orderId,
        bodyLength: data.bodyLength,
        previousVersion: data.previousVersion,
        nextVersion: data.nextVersion,
      },
    },
    tx,
  );
  return audit.id;
}
