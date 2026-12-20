import 'server-only';

import type { Prisma } from '@prisma/client';

import { requireSuperAdmin, requireTenantStoreAccess } from '@/server/auth';
import { getDb } from '@/server/database/client';
import { NotFoundError } from '@/server/errors';
import { Permission } from '@/server/permissions';

/**
 * Alertas de "falha ao criar Pix" já aparecem como saúde da conta na tela de
 * Pagamentos; aqui ficam os que pedem uma decisão sobre dinheiro ou pedido.
 */
const storeAlertWhere = (
  tenantId: string,
  storeId: string,
): Prisma.PaymentProviderAlertWhereInput => ({
  provider: 'MERCADO_PAGO',
  tenantId,
  storeId,
  status: 'OPEN',
  NOT: { code: { startsWith: 'ORDER_CREATE_' } },
});

export interface PaymentAlertView {
  id: string;
  code: string;
  priority: 'HIGH' | 'CRITICAL';
  occurrenceCount: number;
  firstOccurredAt: string;
  lastOccurredAt: string;
  orderId: string | null;
  orderNumber: number | null;
}

async function withOrderNumbers(
  alerts: Array<{
    id: string;
    code: string;
    priority: 'HIGH' | 'CRITICAL';
    occurrenceCount: number;
    firstOccurredAt: Date;
    lastOccurredAt: Date;
    orderId: string | null;
  }>,
): Promise<PaymentAlertView[]> {
  const orderIds = [...new Set(alerts.flatMap((alert) => (alert.orderId ? [alert.orderId] : [])))];
  const orders = orderIds.length
    ? await getDb().order.findMany({
        where: { id: { in: orderIds } },
        select: { id: true, orderNumber: true },
      })
    : [];
  const numberById = new Map(orders.map((order) => [order.id, order.orderNumber]));
  return alerts.map((alert) => ({
    id: alert.id,
    code: alert.code,
    priority: alert.priority,
    occurrenceCount: alert.occurrenceCount,
    firstOccurredAt: alert.firstOccurredAt.toISOString(),
    lastOccurredAt: alert.lastOccurredAt.toISOString(),
    orderId: alert.orderId,
    orderNumber: alert.orderId ? (numberById.get(alert.orderId) ?? null) : null,
  }));
}

const alertSelect = {
  id: true,
  code: true,
  priority: true,
  occurrenceCount: true,
  firstOccurredAt: true,
  lastOccurredAt: true,
  orderId: true,
} satisfies Prisma.PaymentProviderAlertSelect;

const alertOrderBy: Prisma.PaymentProviderAlertOrderByWithRelationInput[] = [
  { priority: 'desc' },
  { lastOccurredAt: 'desc' },
];

export async function listStorePaymentAlerts(
  storeId: string,
): Promise<{ alerts: PaymentAlertView[]; timeZone: string }> {
  const { session, store } = await requireTenantStoreAccess(
    storeId,
    Permission.VIEW_PAYMENT_SETTINGS,
  );
  const alerts = await getDb().paymentProviderAlert.findMany({
    where: storeAlertWhere(session.tenantId, storeId),
    orderBy: alertOrderBy,
    take: 20,
    select: alertSelect,
  });
  return { alerts: await withOrderNumbers(alerts), timeZone: store.timeZone };
}

/** Contagem para o aviso da visão geral; o chamador já validou a loja ativa. */
export function countOpenStorePaymentAlerts(tenantId: string, storeId: string) {
  return getDb().paymentProviderAlert.count({ where: storeAlertWhere(tenantId, storeId) });
}

export async function resolveStorePaymentAlert(storeId: string, alertId: string) {
  const { session } = await requireTenantStoreAccess(storeId, Permission.EDIT_PAYMENT_SETTINGS);
  return getDb().$transaction(async (tx) => {
    const resolved = await tx.paymentProviderAlert.updateMany({
      where: { id: alertId, ...storeAlertWhere(session.tenantId, storeId) },
      data: { status: 'RESOLVED', resolvedAt: new Date() },
    });
    if (resolved.count !== 1) throw new NotFoundError('Alerta de pagamento');
    await tx.auditLog.create({
      data: {
        tenantId: session.tenantId,
        storeId,
        userId: session.userId,
        action: 'UPDATE',
        entity: 'PaymentProviderAlert',
        entityId: alertId,
        metadata: { section: 'payment-alert', nextStatus: 'RESOLVED' },
      },
    });
    return { alertId };
  });
}

export interface AdminPaymentAlertView extends PaymentAlertView {
  tenantId: string | null;
  tenantName: string | null;
  storeName: string | null;
}

/** Visão da plataforma: inclui os alertas sem loja (webhooks) e os de criação. */
export async function listOpenPaymentAlertsForAdmin(): Promise<AdminPaymentAlertView[]> {
  await requireSuperAdmin();
  const db = getDb();
  const alerts = await db.paymentProviderAlert.findMany({
    where: { provider: 'MERCADO_PAGO', status: 'OPEN' },
    orderBy: alertOrderBy,
    take: 50,
    select: { ...alertSelect, tenantId: true, storeId: true },
  });
  const storeIds = [...new Set(alerts.flatMap((alert) => (alert.storeId ? [alert.storeId] : [])))];
  const stores = storeIds.length
    ? await db.store.findMany({
        where: { id: { in: storeIds } },
        select: { id: true, name: true, tenant: { select: { name: true } } },
      })
    : [];
  const storeById = new Map(stores.map((store) => [store.id, store]));
  const views = await withOrderNumbers(alerts);
  return views.map((view, index) => {
    const alert = alerts[index]!;
    const store = alert.storeId ? storeById.get(alert.storeId) : undefined;
    return {
      ...view,
      tenantId: alert.tenantId,
      tenantName: store?.tenant.name ?? null,
      storeName: store?.name ?? null,
    };
  });
}

export async function resolvePaymentAlertAsAdmin(alertId: string) {
  const session = await requireSuperAdmin();
  return getDb().$transaction(async (tx) => {
    const alert = await tx.paymentProviderAlert.findFirst({
      where: { id: alertId, provider: 'MERCADO_PAGO', status: 'OPEN' },
      select: { id: true, tenantId: true, storeId: true },
    });
    if (!alert) throw new NotFoundError('Alerta de pagamento');
    await tx.paymentProviderAlert.update({
      where: { id: alert.id },
      data: { status: 'RESOLVED', resolvedAt: new Date() },
    });
    await tx.auditLog.create({
      data: {
        tenantId: alert.tenantId,
        storeId: alert.storeId,
        userId: session.userId,
        action: 'UPDATE',
        entity: 'PaymentProviderAlert',
        entityId: alert.id,
        metadata: { section: 'payment-alert', nextStatus: 'RESOLVED', by: 'SUPER_ADMIN' },
      },
    });
    return { alertId: alert.id };
  });
}

export interface OnlinePaymentReceiptsView {
  days: number;
  timeZone: string;
  paidCount: number;
  grossAmount: number;
  refundedCount: number;
  refundedAmount: number;
  netOfRefunds: number;
  recent: Array<{
    orderId: string;
    orderNumber: number;
    amount: number;
    paidAt: string;
    refundedAmount: number;
    providerOrderId: string | null;
  }>;
}

/**
 * Recebimentos pelo Pix automático no período: bruto, estornos e o líquido
 * dos estornos. Taxas e data de liberação não vêm na resposta da Orders API;
 * ficam no relatório "Dinheiro liberado" do próprio Mercado Pago.
 */
export async function getStoreOnlinePaymentReceipts(
  storeId: string,
  days = 30,
): Promise<OnlinePaymentReceiptsView> {
  const { session, store } = await requireTenantStoreAccess(
    storeId,
    Permission.VIEW_PAYMENT_SETTINGS,
  );
  const since = new Date(Date.now() - days * 24 * 60 * 60_000);
  const rows = await getDb().mercadoPagoPayment.findMany({
    where: {
      tenantId: session.tenantId,
      storeId,
      payment: { paidAt: { gte: since }, status: { in: ['PAID', 'REFUNDED'] } },
    },
    orderBy: { payment: { paidAt: 'desc' } },
    take: 2000,
    select: {
      orderId: true,
      providerOrderId: true,
      order: { select: { orderNumber: true } },
      payment: { select: { amount: true, paidAt: true, status: true, refundAmount: true } },
    },
  });
  let grossAmount = 0;
  let refundedAmount = 0;
  let refundedCount = 0;
  for (const row of rows) {
    grossAmount += row.payment.amount;
    if (row.payment.status === 'REFUNDED') {
      refundedCount += 1;
      refundedAmount += row.payment.refundAmount ?? row.payment.amount;
    }
  }
  return {
    days,
    timeZone: store.timeZone,
    paidCount: rows.length,
    grossAmount,
    refundedCount,
    refundedAmount,
    netOfRefunds: grossAmount - refundedAmount,
    recent: rows.slice(0, 10).map((row) => ({
      orderId: row.orderId,
      orderNumber: row.order.orderNumber,
      amount: row.payment.amount,
      paidAt: row.payment.paidAt!.toISOString(),
      refundedAmount:
        row.payment.status === 'REFUNDED' ? (row.payment.refundAmount ?? row.payment.amount) : 0,
      providerOrderId: row.providerOrderId,
    })),
  };
}
