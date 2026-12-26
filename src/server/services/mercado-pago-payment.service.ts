import 'server-only';

import { promisedPrepMinutes } from '@/domain/orders/prep-time';
import type { CancelOrderInput } from '@/features/orders/schemas';
import * as workflowService from './order-workflow.service';

import type { PaymentStatus, Prisma } from '@prisma/client';

import {
  cancelMercadoPagoOrder,
  createMercadoPagoPixOrder,
  type MercadoPagoPixOrderDetails,
  getMercadoPagoOrder,
  MercadoPagoApiError,
  refundMercadoPagoOrder,
  searchMercadoPagoOrders,
} from '@/lib/mercado-pago/client';
import { getMercadoPagoConfig, MERCADO_PAGO_PIX_EXPIRATION } from '@/lib/mercado-pago/config';
import { credentialAad, decryptCredential } from '@/lib/mercado-pago/crypto';
import type { MercadoPagoCreatedOrder, MercadoPagoOrder } from '@/lib/mercado-pago/schemas';
import { mapMercadoPagoOrderStatus } from '@/lib/mercado-pago/status-mapper';
import { decideMercadoPagoTransition } from '@/lib/mercado-pago/transition-matrix';
import { getDb } from '@/server/database/client';
import { BusinessRuleError, ConflictError, NotFoundError } from '@/server/errors';
import { restoreLoyaltyRewardForCancelledOrder } from './loyalty.service';
import { appendOrderOutboxEvent } from './order-outbox.service';
import { appendPaymentStatusHistory } from './order-payment-history.service';
import {
  recordPaymentProviderAlert,
  resolveRecoveredPaymentProviderCreationAlerts,
} from './payment-provider-alert.service';
import { markMercadoPagoReauthRequired } from './mercado-pago-connection.service';
import {
  getMercadoPagoOrdersCredential,
  type MercadoPagoOrdersCredential,
} from './mercado-pago-orders-credential.service';

export interface MercadoPagoSyncResult {
  orderId: string;
  storeId: string;
  orderNumber: number;
  paymentStatus: PaymentStatus;
  eventIds: string[];
  becameActionable: boolean;
  failureCode?: string;
}

export type MercadoPagoSyncSource = 'WEBHOOK' | 'RECONCILIATION';

/**
 * Pedido cancelado porque o Pix não foi pago (expirou, foi cancelado ou falhou):
 * devolve o benefício de fidelidade reservado e emite ORDER_CANCELLED, que
 * avisa o cliente por push como qualquer outro cancelamento.
 */
async function recordOnlinePaymentCancellation(
  tx: Prisma.TransactionClient,
  input: {
    tenantId: string;
    storeId: string;
    orderId: string;
    orderNumber: number;
    previousStatus: string;
    paymentStatus: PaymentStatus;
    aggregateVersion: number;
    reasonCode: string;
    occurredAt: Date;
  },
) {
  await restoreLoyaltyRewardForCancelledOrder(tx, input);
  const audit = await tx.auditLog.create({
    data: {
      tenantId: input.tenantId,
      storeId: input.storeId,
      userId: null,
      action: 'ORDER_CANCELLED',
      entity: 'Order',
      entityId: input.orderId,
      metadata: {
        source: 'ONLINE_PAYMENT',
        previousStatus: input.previousStatus,
        nextStatus: 'CANCELLED',
        reasonCode: input.reasonCode,
      },
    },
    select: { id: true },
  });
  const event = await appendOrderOutboxEvent(tx, {
    tenantId: input.tenantId,
    storeId: input.storeId,
    orderId: input.orderId,
    auditLogId: audit.id,
    eventType: 'ORDER_CANCELLED',
    orderNumber: input.orderNumber,
    status: 'CANCELLED',
    paymentStatus: input.paymentStatus,
    aggregateVersion: input.aggregateVersion,
    occurredAt: input.occurredAt,
  });
  return event.id;
}

function centsToAmount(cents: number): string {
  return `${Math.trunc(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;
}

function amountToCents(value: string | undefined): number | null {
  if (!value || !/^\d+(?:\.\d{1,2})?$/u.test(value)) return null;
  const [whole, fraction = ''] = value.split('.');
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  return Number.isSafeInteger(cents) ? cents : null;
}

function firstPayment(order: MercadoPagoOrder | MercadoPagoCreatedOrder) {
  return order.transactions.payments[0] ?? null;
}

class AmbiguousProviderOrderError extends Error {
  readonly code = 'AMBIGUOUS_EXTERNAL_REFERENCE';

  constructor() {
    super('Mais de uma order foi encontrada para a referência local.');
    this.name = 'AmbiguousProviderOrderError';
  }
}

function safeProviderErrorCode(error: unknown): string {
  if (error instanceof MercadoPagoApiError) return error.code.slice(0, 64);
  if (error instanceof AmbiguousProviderOrderError) return error.code;
  if (error instanceof DOMException && error.name === 'AbortError') return 'TIMEOUT';
  if (error instanceof TypeError) return 'NETWORK_ERROR';
  return 'PROVIDER_UNAVAILABLE';
}

export function isRetryableMercadoPagoCreationError(error: unknown): boolean {
  return (
    error instanceof AmbiguousProviderOrderError ||
    (error instanceof MercadoPagoApiError && error.code === 'idempotency_validation_failed') ||
    (error instanceof MercadoPagoApiError &&
      ([402, 409, 423, 429].includes(error.status) || error.status >= 500)) ||
    (error instanceof DOMException && error.name === 'AbortError') ||
    error instanceof TypeError
  );
}

function canRepeatCreationImmediately(error: unknown): boolean {
  if (error instanceof MercadoPagoApiError) {
    if (error.status === 402 || error.status === 409) return false;
    if (![423, 429].includes(error.status) && error.status < 500) return false;
    return error.retryAfterSeconds === null || error.retryAfterSeconds <= 2;
  }
  return (
    (error instanceof DOMException && error.name === 'AbortError') || error instanceof TypeError
  );
}

async function waitBeforeCreationRetry(error: unknown) {
  const retryAfterMs =
    error instanceof MercadoPagoApiError && error.retryAfterSeconds !== null
      ? error.retryAfterSeconds * 1_000
      : 150;
  await new Promise((resolve) => setTimeout(resolve, Math.min(retryAfterMs, 2_000)));
}

function safeExpiration(value: string | undefined): Date | undefined {
  if (!value) return undefined;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

async function writeProviderAudit(
  tx: Prisma.TransactionClient,
  input: {
    tenantId: string;
    storeId: string;
    entityId: string;
    orderId: string;
    previousStatus: string;
    nextStatus: string;
    source?: MercadoPagoSyncSource;
  },
) {
  return tx.auditLog.create({
    data: {
      tenantId: input.tenantId,
      storeId: input.storeId,
      userId: null,
      action: 'PAYMENT_PROVIDER_STATUS_UPDATED',
      entity: 'MercadoPagoPayment',
      entityId: input.entityId,
      metadata: {
        orderId: input.orderId,
        source: input.source ?? 'RECONCILIATION',
        previousStatus: input.previousStatus,
        nextStatus: input.nextStatus,
      },
    },
    select: { id: true },
  });
}

export async function reconcileMercadoPagoOrder(
  providerOrder: MercadoPagoOrder,
  expectedProviderUserId?: string,
  syncSource: MercadoPagoSyncSource = 'RECONCILIATION',
): Promise<MercadoPagoSyncResult | null> {
  const result = await reconcileMercadoPagoOrderState(
    providerOrder,
    expectedProviderUserId,
    syncSource,
  );
  if (result?.paymentStatus !== 'REFUNDED') return result;
  // Estorno confirmado depois do clique em "Reembolsar e cancelar": conclui o
  // cancelamento que ficou esperando, com o motivo escolhido pelo lojista.
  const cancellationEventIds = await completeCancellationAfterRefund(result.orderId);
  return cancellationEventIds.length
    ? { ...result, eventIds: [...result.eventIds, ...cancellationEventIds] }
    : result;
}

/**
 * Guarda o cancelamento pedido junto com um estorno. Gravado antes de pedir o
 * estorno ao provedor, para que um webhook rápido já encontre o pedido.
 */
export async function requestCancellationAfterRefund(
  scope: { tenantId: string; storeId: string; orderId: string },
  request: { reasonCode: string; note?: string; userId: string; userName: string },
) {
  await getDb().mercadoPagoPayment.updateMany({
    where: { tenantId: scope.tenantId, storeId: scope.storeId, orderId: scope.orderId },
    data: {
      cancelAfterRefundReasonCode: request.reasonCode,
      cancelAfterRefundNote: request.note ?? null,
      cancelAfterRefundRequestedById: request.userId,
      cancelAfterRefundRequestedByName: request.userName.slice(0, 150),
      cancelAfterRefundRequestedAt: new Date(),
    },
  });
}

const clearCancellationAfterRefund = {
  cancelAfterRefundReasonCode: null,
  cancelAfterRefundNote: null,
  cancelAfterRefundRequestedById: null,
  cancelAfterRefundRequestedByName: null,
  cancelAfterRefundRequestedAt: null,
} as const;

/**
 * Cancela o pedido cujo estorno acabou de ser confirmado, se o lojista pediu.
 * Devolve os eventos do outbox (avisam a loja e o cliente).
 */
export async function completeCancellationAfterRefund(orderId: string): Promise<string[]> {
  const db = getDb();
  const pending = await db.mercadoPagoPayment.findFirst({
    where: { orderId, cancelAfterRefundRequestedAt: { not: null } },
    select: {
      id: true,
      tenantId: true,
      storeId: true,
      cancelAfterRefundReasonCode: true,
      cancelAfterRefundNote: true,
      cancelAfterRefundRequestedById: true,
      cancelAfterRefundRequestedByName: true,
      order: { select: { status: true, paymentStatus: true, version: true } },
    },
  });
  if (!pending) return [];
  if (pending.order.status === 'CANCELLED' || pending.order.paymentStatus !== 'REFUNDED') {
    if (pending.order.status === 'CANCELLED') {
      await db.mercadoPagoPayment.update({
        where: { id: pending.id },
        data: clearCancellationAfterRefund,
      });
    }
    return [];
  }
  try {
    const result = await workflowService.cancelOrder(
      {
        tenantId: pending.tenantId,
        storeId: pending.storeId,
        userId: pending.cancelAfterRefundRequestedById ?? 'system',
        userName: pending.cancelAfterRefundRequestedByName ?? 'Sistema',
        canConfirmPayment: false,
        canRefundPayment: true,
      },
      {
        orderId,
        expectedVersion: pending.order.version,
        reasonCode: (pending.cancelAfterRefundReasonCode ??
          'OTHER') as CancelOrderInput['reasonCode'],
        note: pending.cancelAfterRefundNote ?? 'Cancelado após a confirmação do reembolso.',
      },
    );
    await db.mercadoPagoPayment.update({
      where: { id: pending.id },
      data: clearCancellationAfterRefund,
    });
    console.info('[MP_CANCELLED_AFTER_REFUND]', { mercadoPagoPaymentId: pending.id });
    return result.outboxEventIds;
  } catch (error) {
    // O estorno já está confirmado; o pedido fica aberto e a loja é avisada
    // para cancelar à mão (por exemplo, se alguém mexeu no pedido no meio).
    console.warn('[MP_CANCEL_AFTER_REFUND_FAILED]', {
      mercadoPagoPaymentId: pending.id,
      code: error instanceof Error ? error.name : 'UNKNOWN',
    });
    await recordPaymentProviderAlert({
      code: 'CANCEL_AFTER_REFUND_FAILED',
      priority: 'HIGH',
      tenantId: pending.tenantId,
      storeId: pending.storeId,
      orderId,
      mercadoPagoPaymentId: pending.id,
    });
    return [];
  }
}

async function reconcileMercadoPagoOrderState(
  providerOrder: MercadoPagoOrder,
  expectedProviderUserId?: string,
  syncSource: MercadoPagoSyncSource = 'RECONCILIATION',
): Promise<MercadoPagoSyncResult | null> {
  const local = await getDb().mercadoPagoPayment.findUnique({
    where: { externalReference: providerOrder.external_reference },
    include: {
      order: {
        select: {
          id: true,
          tenantId: true,
          storeId: true,
          orderNumber: true,
          total: true,
          status: true,
          paymentStatus: true,
          version: true,
        },
      },
      payment: { select: { id: true, status: true, amount: true, provider: true } },
    },
  });
  if (!local) return null;
  const expectedUserId =
    expectedProviderUserId ??
    (
      await getMercadoPagoOrdersCredential(local, {
        allowReconciliation: true,
      })
    ).expectedProviderUserId;
  if (expectedUserId !== providerOrder.user_id || local.payment.provider !== 'MERCADO_PAGO') {
    console.error('[MP_PROVIDER_SCOPE_MISMATCH]', { mercadoPagoPaymentId: local.id });
    await recordPaymentProviderAlert({
      code: 'PROVIDER_SCOPE_MISMATCH',
      priority: 'CRITICAL',
      tenantId: local.tenantId,
      storeId: local.storeId,
      orderId: local.orderId,
      paymentId: local.paymentId,
      mercadoPagoPaymentId: local.id,
    });
    return null;
  }
  const providerPayment = firstPayment(providerOrder);
  const providerPaymentAmount = amountToCents(providerPayment?.amount);
  if (
    (providerOrder.currency !== undefined && providerOrder.currency !== 'BRL') ||
    amountToCents(providerOrder.total_amount) !== local.order.total ||
    (providerPaymentAmount !== null && providerPaymentAmount !== local.order.total)
  ) {
    console.error('[MP_AMOUNT_MISMATCH]', {
      orderId: local.orderId,
      mercadoPagoPaymentId: local.id,
    });
    await getDb().mercadoPagoPayment.update({
      where: { id: local.id },
      data: {
        providerOrderId: providerOrder.id,
        providerStatus: providerOrder.status,
        providerStatusDetail: providerOrder.status_detail,
        lastErrorCode: 'AMOUNT_MISMATCH',
        lastSyncedAt: new Date(),
      },
    });
    await recordPaymentProviderAlert({
      code: 'AMOUNT_MISMATCH',
      priority: 'CRITICAL',
      tenantId: local.tenantId,
      storeId: local.storeId,
      orderId: local.orderId,
      paymentId: local.paymentId,
      mercadoPagoPaymentId: local.id,
    });
    return null;
  }

  const mapped = mapMercadoPagoOrderStatus(providerOrder.status, providerOrder.status_detail);
  if (mapped === 'PAID') {
    const paid = amountToCents(
      providerOrder.total_paid_amount ?? firstPayment(providerOrder)?.paid_amount,
    );
    if (paid !== local.order.total) {
      console.error('[MP_AMOUNT_MISMATCH]', {
        orderId: local.orderId,
        mercadoPagoPaymentId: local.id,
      });
      await recordPaymentProviderAlert({
        code: 'PAID_AMOUNT_MISMATCH',
        priority: 'CRITICAL',
        tenantId: local.tenantId,
        storeId: local.storeId,
        orderId: local.orderId,
        paymentId: local.paymentId,
        mercadoPagoPaymentId: local.id,
      });
      return null;
    }
  }
  if (
    mapped === 'REFUNDED' &&
    amountToCents(providerOrder.total_refunded_amount) !== local.order.total
  ) {
    console.error('[MP_AMOUNT_MISMATCH]', {
      orderId: local.orderId,
      mercadoPagoPaymentId: local.id,
      kind: 'refund',
    });
    await recordPaymentProviderAlert({
      code: 'PARTIAL_REFUND',
      priority: 'CRITICAL',
      tenantId: local.tenantId,
      storeId: local.storeId,
      orderId: local.orderId,
      paymentId: local.paymentId,
      mercadoPagoPaymentId: local.id,
    });
    return null;
  }
  const now = new Date();
  const historySource = syncSource === 'WEBHOOK' ? ('WEBHOOK' as const) : ('SYSTEM' as const);

  return getDb().$transaction(async (tx) => {
    const current = await tx.order.findFirst({
      where: { id: local.orderId, tenantId: local.tenantId, storeId: local.storeId },
      select: {
        id: true,
        tenantId: true,
        storeId: true,
        orderNumber: true,
        total: true,
        status: true,
        paymentStatus: true,
        version: true,
        scheduledFor: true,
        promisedMinMinutes: true,
        promisedMaxMinutes: true,
        payment: { select: { id: true, status: true, amount: true, provider: true } },
        couponReservation: {
          select: { id: true, couponId: true, discount: true, status: true },
        },
        store: {
          select: {
            settings: {
              select: { estimatedTimeMinMinutes: true, estimatedTimeMaxMinutes: true },
            },
          },
        },
      },
    });
    if (!current?.payment || current.payment.provider !== 'MERCADO_PAGO') return null;

    await tx.mercadoPagoPayment.update({
      where: { id: local.id },
      data: {
        creationStatus: 'CREATED',
        providerOrderId: providerOrder.id,
        providerPaymentId: providerPayment?.id ?? null,
        providerStatus: providerOrder.status,
        providerStatusDetail: providerOrder.status_detail,
        qrCode: providerPayment?.payment_method.qr_code ?? local.qrCode,
        ticketUrl: providerPayment?.payment_method.ticket_url ?? local.ticketUrl,
        expiresAt: safeExpiration(providerPayment?.date_of_expiration) ?? local.expiresAt,
        payerEmailCiphertext: null,
        payerEmailIv: null,
        lastErrorCode: mapped === 'REVIEW' ? 'UNMAPPED_STATUS' : null,
        lastSyncedAt: now,
      },
    });
    await resolveRecoveredPaymentProviderCreationAlerts(
      { tenantId: current.tenantId, storeId: current.storeId, recoveredAt: now },
      tx,
    );

    if (mapped === 'PENDING' || mapped === 'REVIEW') {
      if (mapped === 'REVIEW') {
        console.warn('[MP_STATUS_UNMAPPED]', {
          mercadoPagoPaymentId: local.id,
          status: providerOrder.status,
          statusDetail: providerOrder.status_detail,
        });
        await recordPaymentProviderAlert(
          {
            code: 'UNMAPPED_STATUS',
            priority: 'HIGH',
            tenantId: current.tenantId,
            storeId: current.storeId,
            orderId: current.id,
            paymentId: current.payment.id,
            mercadoPagoPaymentId: local.id,
          },
          tx,
        );
      }
      return {
        orderId: current.id,
        storeId: current.storeId,
        orderNumber: current.orderNumber,
        paymentStatus: current.paymentStatus,
        eventIds: [],
        becameActionable: false,
      };
    }

    const decision = decideMercadoPagoTransition({
      currentPaymentStatus: current.paymentStatus,
      currentOrderStatus: current.status,
      mapped,
    });
    if (decision.kind === 'NOOP') {
      return {
        orderId: current.id,
        storeId: current.storeId,
        orderNumber: current.orderNumber,
        paymentStatus: current.paymentStatus,
        eventIds: [],
        becameActionable: false,
      };
    }
    if (decision.kind === 'ALERT') {
      await recordPaymentProviderAlert(
        {
          code: decision.code,
          priority: decision.priority,
          tenantId: current.tenantId,
          storeId: current.storeId,
          orderId: current.id,
          paymentId: current.payment.id,
          mercadoPagoPaymentId: local.id,
        },
        tx,
      );
      return {
        orderId: current.id,
        storeId: current.storeId,
        orderNumber: current.orderNumber,
        paymentStatus: current.paymentStatus,
        eventIds: [],
        becameActionable: false,
      };
    }
    const nextPaymentStatus = decision.paymentStatus;
    const nextOrderStatus = decision.orderStatus;
    const reasonCode = decision.reasonCode;
    // Recusa sem nenhum código Pix entregue ao cliente: o Pix nem chegou a
    // existir, então não é "pagamento não identificado".
    const rejectedAtCreation =
      reasonCode === 'PROVIDER_FAILED' && !local.qrCode && !providerPayment?.payment_method.qr_code;
    const cancellationReasonCode =
      nextOrderStatus === 'CANCELLED'
        ? reasonCode === 'PROVIDER_EXPIRED'
          ? ('PIX_EXPIRED' as const)
          : reasonCode === 'PROVIDER_CANCELLED'
            ? ('PROVIDER_CANCELLED' as const)
            : rejectedAtCreation
              ? ('ONLINE_PAYMENT_CREATION_FAILED' as const)
              : ('PAYMENT_NOT_IDENTIFIED' as const)
        : undefined;
    if (nextOrderStatus === 'CANCELLED' && rejectedAtCreation) {
      await recordPaymentProviderAlert(
        {
          code: 'ORDER_CREATE_REJECTED',
          priority: 'HIGH',
          tenantId: current.tenantId,
          storeId: current.storeId,
          orderId: current.id,
          paymentId: current.payment.id,
          mercadoPagoPaymentId: local.id,
        },
        tx,
      );
    }

    if (current.paymentStatus === nextPaymentStatus && current.status === nextOrderStatus) {
      return {
        orderId: current.id,
        storeId: current.storeId,
        orderNumber: current.orderNumber,
        paymentStatus: current.paymentStatus,
        eventIds: [],
        becameActionable: false,
      };
    }
    const nextVersion = current.version + 1;
    const promised = promisedPrepMinutes(current);
    const orderUpdated = await tx.order.updateMany({
      where: {
        id: current.id,
        tenantId: current.tenantId,
        storeId: current.storeId,
        version: current.version,
        status: current.status,
        paymentStatus: current.paymentStatus,
      },
      data: {
        status: nextOrderStatus,
        paymentStatus: nextPaymentStatus,
        version: { increment: 1 },
        statusChangedAt: nextOrderStatus !== current.status ? now : undefined,
        cancelledAt: nextOrderStatus === 'CANCELLED' ? now : undefined,
        cancellationReasonCode,
        cancellationSource: nextOrderStatus === 'CANCELLED' ? historySource : undefined,
        operationalStartedAt: nextPaymentStatus === 'PAID' ? now : undefined,
        // Pedidos agendados já gravaram o horário escolhido como prazo prometido. Nos
        // demais, a hora sai dos minutos mostrados no envio, não da configuração de agora.
        ...(nextPaymentStatus === 'PAID' && !current.scheduledFor
          ? {
              promisedFulfillmentMinAt: new Date(
                now.getTime() + promised.estimatedTimeMinMinutes * 60_000,
              ),
              promisedFulfillmentMaxAt: new Date(
                now.getTime() + promised.estimatedTimeMaxMinutes * 60_000,
              ),
            }
          : {}),
      },
    });
    if (orderUpdated.count !== 1)
      throw new ConflictError('O pedido foi atualizado durante a conciliação.');

    await appendPaymentStatusHistory(tx, {
      tenantId: current.tenantId,
      storeId: current.storeId,
      orderId: current.id,
      paymentId: current.payment.id,
      fromStatus: current.paymentStatus,
      toStatus: nextPaymentStatus,
      changedById: null,
      actorNameSnapshot: 'Mercado Pago',
      source: historySource,
      reasonCode,
      note: 'Estado confirmado por consulta autenticada ao provedor.',
      orderVersionFrom: current.version,
      orderVersionTo: nextVersion,
      createdAt: now,
    });
    if (nextOrderStatus !== current.status) {
      await tx.orderStatusHistory.create({
        data: {
          orderId: current.id,
          fromStatus: current.status,
          toStatus: nextOrderStatus,
          note: 'Estado atualizado após confirmação do pagamento online.',
          changedBy: 'system',
          actorNameSnapshot: 'Mercado Pago',
          source: historySource,
          reasonCode: cancellationReasonCode,
          versionFrom: current.version,
          versionTo: nextVersion,
        },
      });
    }
    await tx.payment.update({
      where: { id: current.payment.id },
      data: {
        status: nextPaymentStatus,
        paidAt: nextPaymentStatus === 'PAID' ? now : undefined,
        failedAt: nextPaymentStatus === 'FAILED' ? now : undefined,
        failureReasonCode: nextPaymentStatus === 'FAILED' ? reasonCode : undefined,
        cancelledAt: nextPaymentStatus === 'CANCELLED' ? now : undefined,
        refundedAt: nextPaymentStatus === 'REFUNDED' ? now : undefined,
        refundReasonCode: nextPaymentStatus === 'REFUNDED' ? 'PROVIDER_REFUND' : undefined,
        refundAmount: nextPaymentStatus === 'REFUNDED' ? current.payment.amount : undefined,
      },
    });
    if (current.couponReservation && current.couponReservation.status !== 'CONSUMED') {
      if (nextPaymentStatus === 'PAID') {
        // O cliente já pagou o valor com desconto, então o uso é registrado de
        // qualquer forma. Se a reserva tinha expirado e a vaga foi para outro
        // pedido, o cupom passa do limite: fica registrado para a loja revisar.
        const coupon = await tx.coupon.update({
          where: { id: current.couponReservation.couponId },
          data: { usageCount: { increment: 1 } },
          select: { usageCount: true, maxUsages: true },
        });
        if (
          current.couponReservation.status !== 'ACTIVE' &&
          coupon.maxUsages !== null &&
          coupon.usageCount > coupon.maxUsages
        ) {
          console.warn('[COUPON_LATE_PAYMENT_OVER_LIMIT]', {
            couponId: current.couponReservation.couponId,
            orderId: current.id,
            usageCount: coupon.usageCount,
            maxUsages: coupon.maxUsages,
          });
        }
        await tx.couponUsage.create({
          data: {
            couponId: current.couponReservation.couponId,
            orderId: current.id,
            discount: current.couponReservation.discount,
          },
        });
        await tx.couponReservation.update({
          where: { id: current.couponReservation.id },
          data: { status: 'CONSUMED', consumedAt: now, releasedAt: null },
        });
      } else if (
        current.couponReservation.status === 'ACTIVE' &&
        (nextPaymentStatus === 'FAILED' || nextPaymentStatus === 'CANCELLED')
      ) {
        await tx.couponReservation.update({
          where: { id: current.couponReservation.id },
          data: {
            status: reasonCode === 'PROVIDER_EXPIRED' ? 'EXPIRED' : 'RELEASED',
            releasedAt: now,
          },
        });
      }
    }
    if (nextPaymentStatus === 'FAILED' || nextPaymentStatus === 'CANCELLED') {
      await tx.storeOfferUsage.updateMany({
        where: { orderId: current.id, status: 'RESERVED' },
        data: {
          status: reasonCode === 'PROVIDER_EXPIRED' ? 'EXPIRED' : 'RELEASED',
          releasedAt: now,
        },
      });
    }
    const providerAudit = await writeProviderAudit(tx, {
      tenantId: current.tenantId,
      storeId: current.storeId,
      entityId: local.id,
      orderId: current.id,
      previousStatus: current.paymentStatus,
      nextStatus: nextPaymentStatus,
      source: syncSource,
    });
    const eventIds: string[] = [];
    const paymentEvent = await appendOrderOutboxEvent(tx, {
      tenantId: current.tenantId,
      storeId: current.storeId,
      orderId: current.id,
      auditLogId: providerAudit.id,
      eventType: 'PAYMENT_UPDATED',
      orderNumber: current.orderNumber,
      status: nextOrderStatus,
      paymentStatus: nextPaymentStatus,
      aggregateVersion: nextVersion,
      occurredAt: now,
    });
    eventIds.push(paymentEvent.id);
    if (nextOrderStatus === 'CANCELLED' && current.status !== 'CANCELLED') {
      eventIds.push(
        await recordOnlinePaymentCancellation(tx, {
          tenantId: current.tenantId,
          storeId: current.storeId,
          orderId: current.id,
          orderNumber: current.orderNumber,
          previousStatus: current.status,
          paymentStatus: nextPaymentStatus,
          aggregateVersion: nextVersion,
          reasonCode: cancellationReasonCode ?? 'PAYMENT_NOT_IDENTIFIED',
          occurredAt: now,
        }),
      );
    }
    const becameActionable = current.status === 'AWAITING_PAYMENT' && nextOrderStatus === 'PENDING';
    if (becameActionable) {
      const orderAudit = await tx.auditLog.create({
        data: {
          tenantId: current.tenantId,
          storeId: current.storeId,
          userId: null,
          action: 'ORDER_CREATED',
          entity: 'Order',
          entityId: current.id,
          metadata: {
            source: syncSource,
            lifecycle: 'BECAME_ACTIONABLE_AFTER_PAYMENT',
            previousStatus: current.status,
            nextStatus: 'PENDING',
          },
        },
        select: { id: true },
      });
      const orderEvent = await appendOrderOutboxEvent(tx, {
        tenantId: current.tenantId,
        storeId: current.storeId,
        orderId: current.id,
        auditLogId: orderAudit.id,
        eventType: 'ORDER_CREATED',
        orderNumber: current.orderNumber,
        status: 'PENDING',
        paymentStatus: nextPaymentStatus,
        aggregateVersion: nextVersion,
        occurredAt: now,
      });
      eventIds.push(orderEvent.id);
    }
    return {
      orderId: current.id,
      storeId: current.storeId,
      orderNumber: current.orderNumber,
      paymentStatus: nextPaymentStatus,
      eventIds,
      becameActionable,
    };
  });
}

interface LocalMercadoPagoCreation {
  id: string;
  tenantId: string;
  storeId: string;
  orderId: string;
  connectionId: string;
  externalReference: string;
  idempotencyKey: string;
  lastErrorCode: string | null;
  createdAt: Date;
  credentialVersion: number;
  payerEmailCiphertext: string | null;
  payerEmailIv: string | null;
  providerOrderId: string | null;
  creationStatus: 'PENDING' | 'CREATED' | 'RETRYABLE_ERROR' | 'FAILED';
  qrCode: string | null;
  ticketUrl: string | null;
  expiresAt: Date | null;
  order: { total: number };
}

async function recordMercadoPagoCreatedOrder(
  local: LocalMercadoPagoCreation,
  providerOrder: MercadoPagoCreatedOrder,
  expectedProviderUserId: string,
) {
  const providerPayment = firstPayment(providerOrder);
  const providerPaymentAmount = amountToCents(providerPayment?.amount);
  const scopeMismatch =
    providerOrder.external_reference !== local.externalReference ||
    (providerOrder.user_id !== undefined && providerOrder.user_id !== expectedProviderUserId);
  const amountMismatch =
    (providerOrder.currency !== undefined && providerOrder.currency !== 'BRL') ||
    amountToCents(providerOrder.total_amount) !== local.order.total ||
    (providerPaymentAmount !== null && providerPaymentAmount !== local.order.total);

  if (scopeMismatch || amountMismatch) {
    const code = scopeMismatch ? 'PROVIDER_SCOPE_MISMATCH' : 'AMOUNT_MISMATCH';
    console.error(`[MP_${code}]`, {
      mercadoPagoPaymentId: local.id,
      orderId: local.orderId,
    });
    await getDb().mercadoPagoPayment.updateMany({
      where: { id: local.id, tenantId: local.tenantId, storeId: local.storeId },
      data: { lastErrorCode: code, lastSyncedAt: new Date() },
    });
    throw new BusinessRuleError('A resposta do provedor não corresponde ao pagamento local.');
  }

  await getDb().mercadoPagoPayment.updateMany({
    where: { id: local.id, tenantId: local.tenantId, storeId: local.storeId },
    data: {
      creationStatus: 'CREATED',
      providerOrderId: providerOrder.id,
      providerPaymentId: providerPayment?.id ?? null,
      providerStatus: providerOrder.status,
      providerStatusDetail: providerOrder.status_detail,
      qrCode: providerPayment?.payment_method.qr_code ?? local.qrCode,
      ticketUrl: providerPayment?.payment_method.ticket_url ?? local.ticketUrl,
      expiresAt: safeExpiration(providerPayment?.date_of_expiration) ?? local.expiresAt,
      payerEmailCiphertext: null,
      payerEmailIv: null,
      lastErrorCode: null,
      lastSyncedAt: new Date(),
    },
  });
}

async function fetchAndReconcileMercadoPagoOrder(
  local: LocalMercadoPagoCreation,
  initialCredential: MercadoPagoOrdersCredential,
  providerOrderId: string,
) {
  let credential = initialCredential;
  try {
    const providerOrder = await getMercadoPagoOrder({
      accessToken: credential.accessToken,
      orderId: providerOrderId,
    });
    return reconcileMercadoPagoOrder(providerOrder, credential.expectedProviderUserId);
  } catch (error) {
    if (!(error instanceof MercadoPagoApiError) || error.status !== 401) throw error;
    credential = await getMercadoPagoOrdersCredential(local, {
      allowReconciliation: true,
      forceRefresh: true,
    });
    try {
      const providerOrder = await getMercadoPagoOrder({
        accessToken: credential.accessToken,
        orderId: providerOrderId,
      });
      return reconcileMercadoPagoOrder(providerOrder, credential.expectedProviderUserId);
    } catch (retryError) {
      if (
        credential.source === 'OAUTH' &&
        retryError instanceof MercadoPagoApiError &&
        retryError.status === 401
      ) {
        await markMercadoPagoReauthRequired(local.connectionId, 'SECOND_401');
      }
      throw retryError;
    }
  }
}

async function recoverMercadoPagoOrderByExternalReference(
  local: LocalMercadoPagoCreation,
  initialCredential: MercadoPagoOrdersCredential,
) {
  const search = (accessToken: string) =>
    searchMercadoPagoOrders({
      accessToken,
      externalReference: local.externalReference,
      beginDate: new Date(local.createdAt.getTime() - 5 * 60 * 1_000),
      endDate: new Date(Date.now() + 5 * 60 * 1_000),
    });
  let result;
  let credential = initialCredential;
  try {
    result = await search(credential.accessToken);
  } catch (error) {
    if (!(error instanceof MercadoPagoApiError) || error.status !== 401) throw error;
    credential = await getMercadoPagoOrdersCredential(local, {
      allowReconciliation: true,
      forceRefresh: true,
    });
    try {
      result = await search(credential.accessToken);
    } catch (retryError) {
      if (
        credential.source === 'OAUTH' &&
        retryError instanceof MercadoPagoApiError &&
        retryError.status === 401
      ) {
        await markMercadoPagoReauthRequired(local.connectionId, 'SECOND_401');
      }
      throw retryError;
    }
  }
  const matches = result.data.filter(
    (candidate) => candidate.external_reference === local.externalReference,
  );
  if (matches.length > 1) {
    console.error('[MP_AMBIGUOUS_EXTERNAL_REFERENCE]', {
      mercadoPagoPaymentId: local.id,
      matches: matches.length,
    });
    throw new AmbiguousProviderOrderError();
  }
  const providerOrder = matches[0];
  if (!providerOrder) return { found: false, result: null } as const;
  return {
    found: true,
    result: await reconcileMercadoPagoOrder(providerOrder, credential.expectedProviderUserId),
  } as const;
}

async function rotateMercadoPagoIdempotencyKey(
  local: LocalMercadoPagoCreation,
  currentKey: string,
) {
  const nextKey = `pl_${crypto.randomUUID()}`;
  const rotated = await getDb().mercadoPagoPayment.updateMany({
    where: {
      id: local.id,
      tenantId: local.tenantId,
      storeId: local.storeId,
      idempotencyKey: currentKey,
      providerOrderId: null,
    },
    data: { idempotencyKey: nextKey },
  });
  if (rotated.count === 1) return { idempotencyKey: nextKey, providerOrderId: null };

  const current = await getDb().mercadoPagoPayment.findUnique({
    where: { id: local.id },
    select: { idempotencyKey: true, providerOrderId: true },
  });
  if (!current) throw new NotFoundError('Pagamento Mercado Pago');
  return current;
}

async function failCreation(
  mercadoPagoPaymentId: string,
  errorCode: string,
  retryable: boolean,
): Promise<MercadoPagoSyncResult | null> {
  if (retryable) {
    await getDb().mercadoPagoPayment.updateMany({
      where: {
        id: mercadoPagoPaymentId,
        creationStatus: { in: ['PENDING', 'RETRYABLE_ERROR'] },
      },
      data: { creationStatus: 'RETRYABLE_ERROR', lastErrorCode: errorCode },
    });
    return null;
  }

  return getDb().$transaction(async (tx) => {
    const local = await tx.mercadoPagoPayment.findUnique({
      where: { id: mercadoPagoPaymentId },
      include: {
        order: {
          select: {
            id: true,
            tenantId: true,
            storeId: true,
            orderNumber: true,
            status: true,
            paymentStatus: true,
            version: true,
            couponReservation: { select: { id: true, status: true } },
          },
        },
        payment: { select: { id: true, status: true } },
      },
    });
    if (!local) return null;
    await tx.mercadoPagoPayment.update({
      where: { id: local.id },
      data: {
        creationStatus: 'FAILED',
        lastErrorCode: errorCode,
        payerEmailCiphertext: null,
        payerEmailIv: null,
      },
    });
    if (
      local.order.status !== 'AWAITING_PAYMENT' ||
      local.order.paymentStatus !== 'PENDING' ||
      local.payment.status !== 'PENDING'
    ) {
      return null;
    }

    const now = new Date();
    const cancellationReasonCode =
      errorCode === 'PROVIDER_EXPIRED' ? 'PIX_EXPIRED' : 'ONLINE_PAYMENT_CREATION_FAILED';
    const nextVersion = local.order.version + 1;
    const updated = await tx.order.updateMany({
      where: {
        id: local.order.id,
        tenantId: local.order.tenantId,
        storeId: local.order.storeId,
        status: 'AWAITING_PAYMENT',
        paymentStatus: 'PENDING',
        version: local.order.version,
      },
      data: {
        status: 'CANCELLED',
        paymentStatus: 'FAILED',
        version: { increment: 1 },
        statusChangedAt: now,
        cancelledAt: now,
        cancellationReasonCode,
        cancellationSource: 'SYSTEM',
      },
    });
    if (updated.count !== 1) return null;
    await appendPaymentStatusHistory(tx, {
      tenantId: local.order.tenantId,
      storeId: local.order.storeId,
      orderId: local.order.id,
      paymentId: local.payment.id,
      fromStatus: 'PENDING',
      toStatus: 'FAILED',
      changedById: null,
      actorNameSnapshot: 'Mercado Pago',
      source: 'SYSTEM',
      reasonCode: 'PROVIDER_CREATE_FAILED',
      note: 'O provedor recusou definitivamente a criação do Pix.',
      orderVersionFrom: local.order.version,
      orderVersionTo: nextVersion,
      createdAt: now,
    });
    await tx.orderStatusHistory.create({
      data: {
        orderId: local.order.id,
        fromStatus: 'AWAITING_PAYMENT',
        toStatus: 'CANCELLED',
        note: 'A criação do Pix falhou definitivamente.',
        changedBy: 'system',
        actorNameSnapshot: 'Mercado Pago',
        source: 'SYSTEM',
        reasonCode: cancellationReasonCode,
        versionFrom: local.order.version,
        versionTo: nextVersion,
      },
    });
    await tx.payment.update({
      where: { id: local.payment.id },
      data: {
        status: 'FAILED',
        failedAt: now,
        failureReasonCode: 'PROVIDER_CREATE_FAILED',
      },
    });
    if (local.order.couponReservation?.status === 'ACTIVE') {
      await tx.couponReservation.update({
        where: { id: local.order.couponReservation.id },
        data: { status: 'RELEASED', releasedAt: now },
      });
    }
    await tx.storeOfferUsage.updateMany({
      where: { orderId: local.order.id, status: 'RESERVED' },
      data: { status: 'RELEASED', releasedAt: now },
    });
    const audit = await writeProviderAudit(tx, {
      tenantId: local.order.tenantId,
      storeId: local.order.storeId,
      entityId: local.id,
      orderId: local.order.id,
      previousStatus: 'PENDING',
      nextStatus: 'FAILED',
    });
    // Pix que venceu sem pagamento é o caminho normal, não falha da
    // integração: não pode marcar a conta como "cobranças falhando".
    if (errorCode !== 'PROVIDER_EXPIRED')
      await recordPaymentProviderAlert(
        {
          code: `ORDER_CREATE_${errorCode}`.slice(0, 64),
          priority: 'HIGH',
          tenantId: local.order.tenantId,
          storeId: local.order.storeId,
          orderId: local.order.id,
          paymentId: local.payment.id,
          mercadoPagoPaymentId: local.id,
        },
        tx,
      );
    const event = await appendOrderOutboxEvent(tx, {
      tenantId: local.order.tenantId,
      storeId: local.order.storeId,
      orderId: local.order.id,
      auditLogId: audit.id,
      eventType: 'PAYMENT_UPDATED',
      orderNumber: local.order.orderNumber,
      status: 'CANCELLED',
      paymentStatus: 'FAILED',
      aggregateVersion: nextVersion,
      occurredAt: now,
    });
    const cancellationEventId = await recordOnlinePaymentCancellation(tx, {
      tenantId: local.order.tenantId,
      storeId: local.order.storeId,
      orderId: local.order.id,
      orderNumber: local.order.orderNumber,
      previousStatus: 'AWAITING_PAYMENT',
      paymentStatus: 'FAILED',
      aggregateVersion: nextVersion,
      reasonCode: cancellationReasonCode,
      occurredAt: now,
    });
    return {
      orderId: local.order.id,
      storeId: local.order.storeId,
      orderNumber: local.order.orderNumber,
      paymentStatus: 'FAILED',
      eventIds: [event.id, cancellationEventId],
      becameActionable: false,
      failureCode: errorCode,
    };
  });
}

const STATEMENT_DESCRIPTOR_MAX = 22;
// Recusas de validação do corpo do pedido: nada foi cobrado, dá para tentar só com o essencial.
const MERCADO_PAGO_DETAILS_REJECTION_CODES = new Set([
  'unsupported_properties',
  'invalid_properties',
  'property_value',
  'property_type',
  'required_properties',
]);

/** Nome da loja como aparece no extrato: sem acento, só letras, números e espaço. */
export function toStatementDescriptor(storeName: string) {
  const normalized = storeName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase()
    .slice(0, STATEMENT_DESCRIPTOR_MAX)
    .trim();
  return normalized || undefined;
}

/**
 * Dados do pedido que o Mercado Pago usa na análise de risco e na nota de
 * qualidade: itens, nome na fatura, nome do comprador e data de cadastro.
 * Itens só vão quando a soma bate com o total; com desconto, vai um item único
 * com o total, para o Mercado Pago não recusar por diferença de valores.
 */
export async function buildMercadoPagoPixOrderDetails(
  orderId: string,
  deviceSessionId?: string,
): Promise<MercadoPagoPixOrderDetails> {
  const order = await getDb().order.findUnique({
    where: { id: orderId },
    select: {
      orderNumber: true,
      total: true,
      deliveryFee: true,
      customerName: true,
      customer: { select: { createdAt: true } },
      store: { select: { name: true } },
      items: { select: { productName: true, quantity: true, itemTotal: true } },
    },
  });
  if (!order) return { items: [], deviceSessionId };

  const items: MercadoPagoPixOrderDetails['items'] = order.items.map((item) => {
    const divisible = item.quantity > 0 && item.itemTotal % item.quantity === 0;
    return {
      title: (divisible ? item.productName : `${item.quantity}x ${item.productName}`).slice(0, 250),
      quantity: divisible ? item.quantity : 1,
      unitPrice: centsToAmount(divisible ? item.itemTotal / item.quantity : item.itemTotal),
      categoryId: 'food',
    };
  });
  if (order.deliveryFee > 0) {
    items.push({
      title: 'Taxa de entrega',
      quantity: 1,
      unitPrice: centsToAmount(order.deliveryFee),
      categoryId: 'services',
    });
  }
  const itemsTotal = order.items.reduce((sum, item) => sum + item.itemTotal, 0) + order.deliveryFee;
  const summaryItem = {
    title: `Pedido #${order.orderNumber} - ${order.store.name}`.slice(0, 250),
    quantity: 1,
    unitPrice: centsToAmount(order.total),
    categoryId: 'food',
  };

  const [firstName, ...rest] = (order.customerName ?? '').trim().split(/\s+/).filter(Boolean);
  return {
    items: itemsTotal === order.total && items.length ? items : [summaryItem],
    statementDescriptor: toStatementDescriptor(order.store.name),
    payerFirstName: firstName?.slice(0, 100),
    payerLastName: rest.length ? rest.join(' ').slice(0, 100) : undefined,
    payerRegistrationDate: order.customer?.createdAt.toISOString(),
    deviceSessionId,
  };
}

export async function ensureMercadoPagoPixCreated(
  mercadoPagoPaymentId: string,
  options: { deviceSessionId?: string } = {},
): Promise<MercadoPagoSyncResult | null> {
  const local = await getDb().mercadoPagoPayment.findUnique({
    where: { id: mercadoPagoPaymentId },
    include: {
      order: { select: { total: true, status: true, paymentStatus: true } },
      payment: { select: { status: true, provider: true } },
    },
  });
  if (!local) throw new NotFoundError('Pagamento Mercado Pago');

  const canCreateProviderCharge = () =>
    local.order.status === 'AWAITING_PAYMENT' &&
    local.order.paymentStatus === 'PENDING' &&
    local.payment.status === 'PENDING' &&
    local.payment.provider === 'MERCADO_PAGO';

  if (!local.providerOrderId && !canCreateProviderCharge()) {
    console.info('[MP_ORDER_CREATE_SKIPPED_LOCAL_FINAL_STATE]', {
      mercadoPagoPaymentId: local.id,
      orderId: local.orderId,
      orderStatus: local.order.status,
      orderPaymentStatus: local.order.paymentStatus,
      paymentStatus: local.payment.status,
    });
    return null;
  }

  let credential = await getMercadoPagoOrdersCredential(local, {
    allowReconciliation: true,
  });
  if (local.providerOrderId) {
    return fetchAndReconcileMercadoPagoOrder(local, credential, local.providerOrderId);
  }

  let idempotencyKey = local.idempotencyKey;

  if (local.creationStatus === 'RETRYABLE_ERROR') {
    try {
      const recovered = await recoverMercadoPagoOrderByExternalReference(local, credential);
      if (recovered.found) return recovered.result;
    } catch (error) {
      const code = safeProviderErrorCode(error);
      await failCreation(local.id, code, true);
      console.warn('[MP_ORDER_RECOVERY_FAILED]', {
        mercadoPagoPaymentId: local.id,
        code,
      });
      return null;
    }
    if (local.lastErrorCode === 'idempotency_validation_failed') {
      const rotated = await rotateMercadoPagoIdempotencyKey(local, idempotencyKey);
      if (rotated.providerOrderId) {
        return fetchAndReconcileMercadoPagoOrder(local, credential, rotated.providerOrderId);
      }
      idempotencyKey = rotated.idempotencyKey;
    }
  }

  if (!local.payerEmailCiphertext || !local.payerEmailIv) {
    throw new BusinessRuleError(
      'Não foi possível recuperar os dados necessários para gerar o Pix.',
    );
  }
  const config = getMercadoPagoConfig();
  const payerEmail = await decryptCredential(
    { ciphertext: local.payerEmailCiphertext, iv: local.payerEmailIv },
    config.encryptionKey,
    credentialAad({
      tenantId: local.tenantId,
      storeId: local.storeId,
      provider: 'MERCADO_PAGO',
      kind: 'payer_email',
      version: local.credentialVersion,
    }),
  );

  let lastError: unknown;
  let sendDetails = true;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const current = await getDb().order.findFirst({
      where: {
        id: local.orderId,
        tenantId: local.tenantId,
        storeId: local.storeId,
        status: 'AWAITING_PAYMENT',
        paymentStatus: 'PENDING',
        payment: { status: 'PENDING', provider: 'MERCADO_PAGO' },
      },
      select: { id: true },
    });
    if (!current) {
      console.info('[MP_ORDER_CREATE_SKIPPED_STATE_CHANGED]', {
        mercadoPagoPaymentId: local.id,
        orderId: local.orderId,
      });
      return null;
    }

    let createdOrder: MercadoPagoCreatedOrder;
    try {
      createdOrder = await createMercadoPagoPixOrder({
        accessToken: credential.accessToken,
        idempotencyKey,
        totalAmount: centsToAmount(local.order.total),
        externalReference: local.externalReference,
        payerEmail,
        environment: config.oauthEnvironment,
        expiration: MERCADO_PAGO_PIX_EXPIRATION,
        details: sendDetails
          ? await buildMercadoPagoPixOrderDetails(local.orderId, options.deviceSessionId).catch(
              () => undefined,
            )
          : undefined,
      });
      console.info('[MP_ORDER_CREATED]', {
        mercadoPagoPaymentId: local.id,
        orderId: local.orderId,
        // Só se veio ou não: o valor do Device ID não vai para o registro.
        withDetails: sendDetails,
        withDeviceSessionId: Boolean(options.deviceSessionId),
      });
    } catch (error) {
      lastError = error;
      // Se o Mercado Pago recusar algum dos dados extras (itens, comprador,
      // aparelho), registra quais campos e tenta de novo só com o essencial.
      // A recusa acontece na validação, antes de criar a cobrança.
      if (
        sendDetails &&
        error instanceof MercadoPagoApiError &&
        error.status === 400 &&
        MERCADO_PAGO_DETAILS_REJECTION_CODES.has(error.code)
      ) {
        console.warn('[MP_ORDER_DETAILS_REJECTED]', {
          mercadoPagoPaymentId: local.id,
          code: error.code,
          paths: error.validationIssues.map((issue) => issue.path).slice(0, 10),
        });
        sendDetails = false;
        attempt -= 1;
        continue;
      }
      if (attempt === 0 && error instanceof MercadoPagoApiError && error.status === 401) {
        credential = await getMercadoPagoOrdersCredential(local, {
          forceRefresh: true,
        });
        continue;
      }
      if (
        credential.source === 'OAUTH' &&
        attempt === 1 &&
        error instanceof MercadoPagoApiError &&
        error.status === 401
      ) {
        await markMercadoPagoReauthRequired(local.connectionId, 'SECOND_401');
      }

      if (error instanceof MercadoPagoApiError && error.code === 'idempotency_validation_failed') {
        try {
          const recovered = await recoverMercadoPagoOrderByExternalReference(local, credential);
          if (recovered.found) return recovered.result;
        } catch (recoveryError) {
          if (recoveryError instanceof AmbiguousProviderOrderError) lastError = recoveryError;
          break;
        }
        if (attempt === 0) {
          const rotated = await rotateMercadoPagoIdempotencyKey(local, idempotencyKey);
          if (rotated.providerOrderId) {
            return fetchAndReconcileMercadoPagoOrder(local, credential, rotated.providerOrderId);
          }
          idempotencyKey = rotated.idempotencyKey;
          continue;
        }
        break;
      }

      if (isRetryableMercadoPagoCreationError(error)) {
        try {
          const recovered = await recoverMercadoPagoOrderByExternalReference(local, credential);
          if (recovered.found) return recovered.result;
        } catch (recoveryError) {
          // A falha da busca não transforma uma criação originalmente ambígua
          // em falha definitiva. Mantemos o erro original, exceto quando a
          // própria busca comprova referências duplicadas.
          if (recoveryError instanceof AmbiguousProviderOrderError) {
            lastError = recoveryError;
          }
          break;
        }
      }
      if (attempt === 0 && canRepeatCreationImmediately(error)) {
        await waitBeforeCreationRetry(error);
        continue;
      }
      break;
    }

    await recordMercadoPagoCreatedOrder(local, createdOrder, credential.expectedProviderUserId);
    try {
      return await fetchAndReconcileMercadoPagoOrder(local, credential, createdOrder.id);
    } catch (error) {
      const code = safeProviderErrorCode(error);
      await getDb().mercadoPagoPayment.updateMany({
        where: { id: local.id, tenantId: local.tenantId, storeId: local.storeId },
        data: { lastErrorCode: code },
      });
      console.warn('[MP_ORDER_CANONICAL_SYNC_FAILED]', {
        mercadoPagoPaymentId: local.id,
        code,
      });
      return null;
    }
  }
  const retryable = isRetryableMercadoPagoCreationError(lastError);
  const code = safeProviderErrorCode(lastError);
  const failureResult = await failCreation(local.id, code, retryable);
  console.warn('[MP_ORDER_CREATE_FAILED]', { mercadoPagoPaymentId: local.id, code, retryable });
  return failureResult;
}

export async function getMercadoPagoPaymentPresentation(orderId: string) {
  return getDb().mercadoPagoPayment.findUnique({
    where: { orderId },
    select: {
      creationStatus: true,
      qrCode: true,
      ticketUrl: true,
      expiresAt: true,
      providerStatus: true,
      providerStatusDetail: true,
    },
  });
}

/**
 * Reembolsa no Mercado Pago o Pix automático de um pedido pago e concilia o
 * resultado (o pagamento vira REFUNDED). O cancelamento do pedido fica com o
 * chamador, depois do reembolso confirmado.
 */
export async function refundMercadoPagoPaymentForOrder(scope: {
  tenantId: string;
  storeId: string;
  orderId: string;
}) {
  const local = await getDb().mercadoPagoPayment.findFirst({
    where: { tenantId: scope.tenantId, storeId: scope.storeId, orderId: scope.orderId },
    select: {
      id: true,
      connectionId: true,
      externalReference: true,
      providerOrderId: true,
      order: { select: { paymentStatus: true } },
    },
  });
  if (!local) throw new NotFoundError('Pagamento online');
  if (!local.providerOrderId) {
    throw new BusinessRuleError('Este Pix ainda não foi criado no Mercado Pago.');
  }
  if (local.order.paymentStatus === 'REFUNDED') return null;
  if (local.order.paymentStatus !== 'PAID') {
    throw new BusinessRuleError('Só é possível reembolsar um Pix já pago.');
  }
  const providerOrderId = local.providerOrderId;
  let credential = await getMercadoPagoOrdersCredential(local, {
    allowReconciliation: true,
  });
  const refund = async () => {
    try {
      await refundMercadoPagoOrder({
        accessToken: credential.accessToken,
        orderId: providerOrderId,
        // Mesma chave em toda tentativa: um clique duplo não reembolsa duas vezes.
        idempotencyKey: `refund-${local.id}`,
      });
    } catch (error) {
      // Já reembolsado (por outra tentativa ou pelo app do Mercado Pago): só concilia.
      if (error instanceof MercadoPagoApiError && /already_refunded/iu.test(error.code)) return;
      throw error;
    }
  };
  try {
    await refund();
  } catch (error) {
    if (!(error instanceof MercadoPagoApiError) || error.status !== 401) {
      console.error('[MP_REFUND_FAILED]', {
        mercadoPagoPaymentId: local.id,
        code: safeProviderErrorCode(error),
      });
      throw new BusinessRuleError(
        'O Mercado Pago não aceitou o reembolso agora. Tente de novo em instantes ou reembolse pelo app do Mercado Pago.',
      );
    }
    credential = await getMercadoPagoOrdersCredential(local, {
      allowReconciliation: true,
      forceRefresh: true,
    });
    await refund();
  }
  console.info('[MP_REFUND_REQUESTED]', { mercadoPagoPaymentId: local.id });
  const providerOrder = await getMercadoPagoOrder({
    accessToken: credential.accessToken,
    orderId: providerOrderId,
  });
  return reconcileMercadoPagoOrder(
    providerOrder,
    credential.expectedProviderUserId,
    'RECONCILIATION',
  );
}

/** Folga depois do vencimento: um Pix pago no último segundo ainda compensa. */
const EXPIRATION_GRACE_MS = 3 * 60_000;
/** Sem cobrança confirmada no provedor, o pedido desiste depois disso. */
const UNCONFIRMED_CREATION_DEADLINE_MS = 35 * 60_000;
/**
 * Limite final: se até aqui não foi possível cancelar nem confirmar no
 * provedor, o pedido é encerrado mesmo assim e fica um alerta para a loja.
 */
const FORCED_EXPIRATION_MS = 2 * 60 * 60_000;

function isMercadoPagoPaymentPastDeadline(
  candidate: { expiresAt: Date | null; createdAt: Date },
  now: Date,
) {
  if (candidate.expiresAt) {
    return candidate.expiresAt.getTime() + EXPIRATION_GRACE_MS <= now.getTime();
  }
  return now.getTime() - candidate.createdAt.getTime() > UNCONFIRMED_CREATION_DEADLINE_MS;
}

function isForcedExpiration(local: { expiresAt: Date | null; createdAt: Date }, now: Date) {
  const reference = local.expiresAt ?? local.createdAt;
  return now.getTime() - reference.getTime() > FORCED_EXPIRATION_MS;
}

async function forceExpiration(local: LocalMercadoPagoCreation, code: string) {
  await recordPaymentProviderAlert({
    code,
    priority: 'HIGH',
    tenantId: local.tenantId,
    storeId: local.storeId,
    orderId: local.orderId,
    mercadoPagoPaymentId: local.id,
  });
  return failCreation(local.id, 'PROVIDER_EXPIRED', false);
}

/**
 * Encerra um Pix vencido sem deixar a cobrança aberta no Mercado Pago:
 * primeiro confere o estado no provedor, depois cancela a order lá e só então
 * cancela o pedido aqui. Se o provedor disser que já foi pago, concilia como
 * pago. Falha temporária fica para a próxima rodada da varredura.
 */
export async function expireMercadoPagoPayment(
  mercadoPagoPaymentId: string,
  now: Date = new Date(),
): Promise<MercadoPagoSyncResult | null> {
  const local = await getDb().mercadoPagoPayment.findUnique({
    where: { id: mercadoPagoPaymentId },
    include: {
      order: { select: { total: true, status: true, paymentStatus: true } },
      payment: { select: { status: true, provider: true } },
    },
  });
  if (!local) throw new NotFoundError('Pagamento Mercado Pago');
  if (local.order.status !== 'AWAITING_PAYMENT' || local.payment.status !== 'PENDING') {
    return null;
  }

  let credential: MercadoPagoOrdersCredential;
  try {
    credential = await getMercadoPagoOrdersCredential(local, {
      allowReconciliation: true,
    });
  } catch (error) {
    if (isForcedExpiration(local, now)) return forceExpiration(local, 'EXPIRY_UNCONFIRMED');
    throw error;
  }

  let providerOrderId = local.providerOrderId;
  if (!providerOrderId) {
    // A criação pode ter dado certo no provedor sem a resposta chegar aqui.
    let recovered;
    try {
      recovered = await recoverMercadoPagoOrderByExternalReference(local, credential);
    } catch (error) {
      if (isForcedExpiration(local, now)) return forceExpiration(local, 'EXPIRY_UNCONFIRMED');
      throw error;
    }
    if (!recovered.found) return failCreation(local.id, 'PROVIDER_EXPIRED', false);
    if (recovered.result && recovered.result.paymentStatus !== 'PENDING') return recovered.result;
    const linked = await getDb().mercadoPagoPayment.findUnique({
      where: { id: local.id },
      select: { providerOrderId: true },
    });
    providerOrderId = linked?.providerOrderId ?? null;
    if (!providerOrderId) {
      if (isForcedExpiration(local, now)) return forceExpiration(local, 'EXPIRY_UNCONFIRMED');
      return null;
    }
  } else {
    let synced;
    try {
      synced = await fetchAndReconcileMercadoPagoOrder(local, credential, providerOrderId);
    } catch (error) {
      if (isForcedExpiration(local, now)) return forceExpiration(local, 'EXPIRY_UNCONFIRMED');
      throw error;
    }
    if (synced && synced.paymentStatus !== 'PENDING') return synced;
  }

  try {
    await cancelMercadoPagoOrder({
      accessToken: credential.accessToken,
      orderId: providerOrderId,
      idempotencyKey: `cancel-${local.id}`,
    });
    console.info('[MP_ORDER_CANCELLED_AFTER_EXPIRATION]', { mercadoPagoPaymentId: local.id });
  } catch (error) {
    console.warn('[MP_ORDER_CANCEL_FAILED]', {
      mercadoPagoPaymentId: local.id,
      code: safeProviderErrorCode(error),
    });
    // O provedor pode ter recusado porque a order já foi paga ou encerrada:
    // a consulta decide. Se continuar pendente, tenta de novo na próxima rodada.
    let synced = null;
    try {
      synced = await fetchAndReconcileMercadoPagoOrder(local, credential, providerOrderId);
    } catch {
      // Sem resposta do provedor agora: decide abaixo pelo limite final.
    }
    if (synced && synced.paymentStatus !== 'PENDING') return synced;
    if (isForcedExpiration(local, now)) return forceExpiration(local, 'EXPIRY_UNCONFIRMED');
    return null;
  }

  // O provedor só cancela uma order que não foi paga; o aviso de cancelamento
  // que chegar depois encontra o pedido já encerrado e é ignorado.
  return failCreation(local.id, 'PROVIDER_EXPIRED', false);
}

export async function reconcilePendingMercadoPagoPayments(options?: {
  limit?: number;
  concurrency?: number;
}) {
  const db = getDb();
  const now = new Date();
  const limit = Math.min(Math.max(options?.limit ?? 25, 1), 100);
  const concurrency = Math.min(Math.max(options?.concurrency ?? 3, 1), 5);
  const candidates = await db.mercadoPagoPayment.findMany({
    // Quem decide se ainda precisa olhar é o pedido local (aguardando o Pix),
    // não o último status do provedor: um Pix vencido chega como
    // `canceled/expired` e não pode sair da varredura antes de encerrar o pedido.
    where: {
      payment: { status: 'PENDING' },
      order: { status: 'AWAITING_PAYMENT' },
    },
    orderBy: [{ lastSyncedAt: 'asc' }, { createdAt: 'asc' }],
    take: limit,
    select: { id: true, providerOrderId: true, expiresAt: true, createdAt: true },
  });

  let next = 0;
  let synchronized = 0;
  let failed = 0;
  await Promise.all(
    Array.from({ length: Math.min(concurrency, candidates.length) }, async () => {
      while (next < candidates.length) {
        const candidate = candidates[next++];
        if (!candidate) continue;
        try {
          if (isMercadoPagoPaymentPastDeadline(candidate, now)) {
            await expireMercadoPagoPayment(candidate.id, now);
          } else {
            await ensureMercadoPagoPixCreated(candidate.id);
          }
          synchronized += 1;
        } catch (error) {
          failed += 1;
          console.warn('[MP_PERIODIC_RECONCILIATION_FAILED]', {
            mercadoPagoPaymentId: candidate.id,
            code: safeProviderErrorCode(error),
          });
        }
      }
    }),
  );

  const expiredReservations = await db.couponReservation.updateMany({
    where: {
      status: 'ACTIVE',
      expiresAt: { lte: now },
      order: { status: 'AWAITING_PAYMENT', paymentStatus: 'PENDING' },
    },
    data: { status: 'EXPIRED', releasedAt: now },
  });
  const releasedConnections = await db.storePaymentProviderConnection.updateMany({
    where: {
      provider: 'MERCADO_PAGO',
      status: 'DISCONNECTED',
      mercadoPagoPayments: { none: { payment: { status: 'PENDING' } } },
    },
    data: {
      accessTokenCiphertext: null,
      accessTokenIv: null,
      refreshTokenCiphertext: null,
      refreshTokenIv: null,
      tokenExpiresAt: null,
    },
  });
  return {
    selected: candidates.length,
    synchronized,
    failed,
    expiredReservations: expiredReservations.count,
    releasedConnections: releasedConnections.count,
  };
}

/**
 * Conciliação diária: consulta de novo no Mercado Pago cada cobrança dos
 * últimos 2 dias que não foi conferida nas últimas 6 horas e concilia o
 * resultado. Pega o que o webhook não trouxe depois do pagamento: estorno ou
 * contestação feitos no app do Mercado Pago, pagamento em pedido já encerrado,
 * valor diferente. Divergências viram alertas pelo próprio fluxo de conciliação.
 */
export async function reconcileRecentMercadoPagoOrders(
  options: { limit?: number; now?: Date } = {},
) {
  const now = options.now ?? new Date();
  const db = getDb();
  const candidates = await db.mercadoPagoPayment.findMany({
    where: {
      providerOrderId: { not: null },
      createdAt: { gte: new Date(now.getTime() - 2 * 24 * 60 * 60_000) },
      OR: [
        { lastSyncedAt: null },
        { lastSyncedAt: { lt: new Date(now.getTime() - 6 * 60 * 60_000) } },
      ],
    },
    orderBy: { createdAt: 'asc' },
    take: options.limit ?? 100,
    select: { id: true },
  });

  let checked = 0;
  let changed = 0;
  let failed = 0;
  for (const candidate of candidates) {
    const local = await db.mercadoPagoPayment.findUnique({
      where: { id: candidate.id },
      include: {
        order: { select: { total: true, status: true, paymentStatus: true } },
        payment: { select: { status: true, provider: true } },
      },
    });
    if (!local?.providerOrderId) continue;
    try {
      const credential = await getMercadoPagoOrdersCredential(local, {
        allowReconciliation: true,
      });
      const before = local.payment.status;
      const result = await fetchAndReconcileMercadoPagoOrder(
        local,
        credential,
        local.providerOrderId,
      );
      if (result && result.paymentStatus !== before) changed += 1;
      checked += 1;
    } catch (error) {
      failed += 1;
      console.warn('[MP_DAILY_RECONCILIATION_FAILED]', {
        mercadoPagoPaymentId: local.id,
        code: safeProviderErrorCode(error),
      });
    } finally {
      // Marca como conferido mesmo em falha, para não travar a fila; a próxima
      // janela de 6 horas tenta de novo enquanto a cobrança tiver menos de 2 dias.
      await db.mercadoPagoPayment.update({
        where: { id: local.id },
        data: { lastSyncedAt: new Date() },
      });
    }
  }
  return { candidates: candidates.length, checked, changed, failed };
}
