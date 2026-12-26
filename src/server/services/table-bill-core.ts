import 'server-only';

import type { Prisma } from '@prisma/client';

import {
  countBlockingServiceRequests,
  evaluateDiningSessionClose,
  isDiningSessionPaymentResolved,
} from '@/domain/dining-room';
import {
  buildTableBill,
  distributePaymentMethods,
  effectiveServiceFee,
  type TableBill,
} from '@/domain/table-bill';
import { validatePixKey } from '@/lib/brazil';
import { formatCurrency } from '@/lib/utils';
import { activePaymentsArgs } from '@/server/repositories/dining-table-session.repository';
import type { TableBillDto, TablePaymentMethod } from '@/types/table-bill';

import type { OrderMutationContext, OrderMutationResult } from './order-mutation.types';
import { confirmManualPaymentInTransaction } from './order-payment.service';

export interface TableActor {
  tenantId: string;
  storeId: string;
  userId: string;
  userName: string;
}

export const billSettingsSelect = {
  waiterCanReceivePayments: true,
  serviceFeeEnabled: true,
  serviceFeeBasisPoints: true,
  acceptsPix: true,
  pixKeyType: true,
  pixKey: true,
  pixRecipient: true,
  acceptsCash: true,
  acceptsCardInPerson: true,
} satisfies Prisma.StoreSettingsSelect;

export const billSessionSelect = {
  id: true,
  status: true,
  version: true,
  diningTableId: true,
  openedAt: true,
  guestCount: true,
  splitCount: true,
  serviceFeeBasisPoints: true,
  serviceFeeWaivedAt: true,
  splitSettledCents: true,
  mergedIntoSessionId: true,
  diningTable: { select: { id: true, label: true } },
  mergedSessions: {
    where: { status: 'OPEN' },
    select: { id: true, diningTableId: true, diningTable: { select: { label: true } } },
  },
  orders: {
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      orderNumber: true,
      status: true,
      paymentStatus: true,
      paymentMethod: true,
      total: true,
      version: true,
      createdAt: true,
      payment: { select: { provider: true } },
      items: { select: { quantity: true } },
    },
  },
  payments: activePaymentsArgs,
  serviceRequests: {
    where: { status: 'OPEN' },
    select: { id: true, type: true, createdAt: true },
  },
  store: {
    select: {
      name: true,
      address: { select: { city: true } },
      settings: { select: billSettingsSelect },
    },
  },
} satisfies Prisma.DiningTableSessionSelect;

export type BillSession = Prisma.DiningTableSessionGetPayload<{ select: typeof billSessionSelect }>;

export function findBillSession(
  client: Pick<Prisma.TransactionClient, 'diningTableSession'>,
  scope: { tenantId: string; storeId: string },
  sessionId: string,
) {
  return client.diningTableSession.findFirst({
    where: { id: sessionId, tenantId: scope.tenantId, storeId: scope.storeId },
    select: billSessionSelect,
  });
}

type FeeSession = Pick<BillSession, 'serviceFeeBasisPoints' | 'serviceFeeWaivedAt'>;
type FeeSettings = { serviceFeeEnabled: boolean; serviceFeeBasisPoints: number } | null;

export function sessionServiceFee(session: FeeSession, settings: FeeSettings) {
  return effectiveServiceFee({
    storeEnabled: settings?.serviceFeeEnabled ?? false,
    storeBasisPoints: settings?.serviceFeeBasisPoints ?? 0,
    sessionBasisPoints: session.serviceFeeBasisPoints,
    waived: session.serviceFeeWaivedAt !== null,
  });
}

/** Pagamentos lidos com `activePaymentsArgs`: os cancelados já ficaram de fora. */
export function activePayments(payments: BillSession['payments']) {
  return payments.flatMap((payment) =>
    payment.status === 'CANCELLED' ? [] : [{ ...payment, status: payment.status }],
  );
}

export function sessionBill(
  session: BillSession,
  overrides: { people?: number; waived?: boolean } = {},
): TableBill {
  const fee = {
    serviceFeeBasisPoints: session.serviceFeeBasisPoints,
    serviceFeeWaivedAt:
      overrides.waived === undefined
        ? session.serviceFeeWaivedAt
        : overrides.waived
          ? new Date()
          : null,
  };
  return buildTableBill({
    orders: session.orders,
    splitSettledCents: session.splitSettledCents,
    serviceFeeBasisPoints: sessionServiceFee(fee, session.store.settings),
    payments: activePayments(session.payments),
    people: overrides.people ?? session.splitCount ?? session.guestCount ?? 1,
  });
}

/** Formas que a loja aceita na mesa. Pix exige uma chave válida. */
export function tablePaymentMethods(
  settings: BillSession['store']['settings'],
): TablePaymentMethod[] {
  if (!settings) return [];
  const pix =
    settings.acceptsPix &&
    settings.pixKeyType !== null &&
    settings.pixKey !== null &&
    validatePixKey(settings.pixKeyType, settings.pixKey);
  return [
    ...(pix ? (['PIX'] as const) : []),
    ...(settings.acceptsCardInPerson ? (['CARD_IN_PERSON'] as const) : []),
    ...(settings.acceptsCash ? (['CASH'] as const) : []),
  ];
}

export function receiveBlockedReason(session: Pick<BillSession, 'orders'>): string | null {
  if (session.orders.some((order) => order.status === 'PENDING')) {
    return 'Há pedido novo do cliente. Aceite ou cancele antes de receber.';
  }
  if (session.orders.some((order) => order.status === 'AWAITING_PAYMENT')) {
    return 'O cliente está pagando um pedido pelo celular. Aguarde a confirmação.';
  }
  return null;
}

export function closeBlockedReason(session: BillSession, bill = sessionBill(session)) {
  const evaluation = evaluateDiningSessionClose({
    orders: session.orders,
    openRequestCount: countBlockingServiceRequests(session.serviceRequests),
  });
  if (evaluation.activeOrderCount > 0) return evaluation.message;
  if (bill.waitingCents > 0) {
    return `Falta o caixa confirmar ${formatCurrency(bill.waitingCents)} em Pix.`;
  }
  if (bill.remainingCents > 0) {
    const onlyFee = session.orders.every(isDiningSessionPaymentResolved);
    return onlyFee
      ? `Falta receber ${formatCurrency(bill.remainingCents)} da taxa de serviço. Receba ou retire a taxa.`
      : `Falta receber ${formatCurrency(bill.remainingCents)}.`;
  }
  return evaluation.message;
}

export function toTableBillDto(
  session: BillSession,
  capabilities: { canReceive: boolean; canConfirmPix: boolean },
): TableBillDto {
  const bill = sessionBill(session);
  const { settings } = session.store;
  const methods = tablePaymentMethods(settings);
  const feeBasisPoints = sessionServiceFee(
    { serviceFeeBasisPoints: session.serviceFeeBasisPoints, serviceFeeWaivedAt: null },
    settings,
  );
  const pix =
    capabilities.canReceive && methods.includes('PIX') && settings?.pixKeyType && settings.pixKey
      ? {
          keyType: settings.pixKeyType,
          key: settings.pixKey,
          recipientName: settings.pixRecipient ?? session.store.name,
          city: session.store.address?.city ?? '',
        }
      : null;
  return {
    ...bill,
    sessionId: session.id,
    version: session.version,
    tableLabel: session.diningTable.label,
    mergedLabels: session.mergedSessions.map((merged) => merged.diningTable.label),
    guestCount: session.guestCount,
    itemCount: session.orders
      .filter((order) => order.status !== 'CANCELLED')
      .reduce(
        (total, order) => total + order.items.reduce((sum, item) => sum + item.quantity, 0),
        0,
      ),
    serviceFee:
      feeBasisPoints > 0
        ? { basisPoints: feeBasisPoints, waived: session.serviceFeeWaivedAt !== null }
        : null,
    methods,
    pix,
    sentToCashier: session.serviceRequests.some((request) => request.type === 'BILL'),
    ...capabilities,
    receiveBlockedReason: receiveBlockedReason(session),
    closeBlockedReason: closeBlockedReason(session, bill),
  };
}

/**
 * Conta por pessoa quitada: marca os pedidos da mesa como pagos na mesma
 * transação. Enquanto faltar um centavo, nenhum pedido muda.
 */
export async function settleTableOrders(
  tx: Prisma.TransactionClient,
  actor: TableActor,
  sessionId: string,
): Promise<OrderMutationResult[]> {
  const session = await findBillSession(tx, actor, sessionId);
  if (!session || session.payments.length === 0) return [];
  if (!sessionBill(session).settled || receiveBlockedReason(session)) return [];
  const unpaid = session.orders.filter(
    (order) => order.status !== 'CANCELLED' && !isDiningSessionPaymentResolved(order),
  );
  if (!unpaid.length) return [];

  const context: OrderMutationContext = {
    ...actor,
    canConfirmPayment: true,
    canRefundPayment: false,
  };
  const methods = distributePaymentMethods(
    unpaid,
    session.payments.filter((payment) => payment.status === 'CONFIRMED'),
    unpaid[0]!.paymentMethod,
  );
  const results: OrderMutationResult[] = [];
  for (const order of unpaid) {
    const method = methods.get(order.id)!;
    if (method !== order.paymentMethod) {
      await tx.order.update({
        where: { id: order.id },
        data: { paymentMethod: method, ...(method === 'CASH' ? {} : { changeFor: null }) },
      });
      await tx.payment.update({ where: { orderId: order.id }, data: { method } });
    }
    // O método do pedido é aproximado: o Fechamento lê os pagamentos por pessoa.
    await tx.payment.update({ where: { orderId: order.id }, data: { splitSettled: true } });
    results.push(
      await confirmManualPaymentInTransaction(tx, context, {
        orderId: order.id,
        expectedVersion: order.version,
      }),
    );
  }
  await tx.diningTableSession.update({
    where: { id: session.id },
    data: {
      splitSettledCents: { increment: unpaid.reduce((total, order) => total + order.total, 0) },
      version: { increment: 1 },
    },
  });
  // Conta paga encerra o pedido de conta, como no recebimento do Salão.
  await tx.diningTableServiceRequest.updateMany({
    where: { diningTableSessionId: session.id, status: 'OPEN', type: 'BILL' },
    data: {
      status: 'RESOLVED',
      resolvedAt: new Date(),
      resolvedById: actor.userId,
      version: { increment: 1 },
    },
  });
  return results;
}
