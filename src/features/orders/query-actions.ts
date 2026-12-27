'use server';

import type { z } from 'zod';

import {
  dailyMetricsInputSchema,
  orderBoardFiltersSchema,
  orderBoardLaneInputSchema,
  orderDetailsInputSchema,
  orderHistoryInputSchema,
  orderInternalNotesInputSchema,
  orderNotificationSignalsInputSchema,
  orderQueueFiltersSchema,
  staleOrdersInputSchema,
} from '@/features/orders/query-schemas';
import { actionError, actionSuccess, ValidationError } from '@/server/errors';
import { Permission } from '@/server/permissions';
import * as queryService from '@/server/services/order-query.service';
import { getOwnDeliveries, listCouriers } from '@/server/services/courier.service';
import { getOrderInternalNotes } from '@/server/services/order-internal-note.service';
import { requireActiveStoreContext } from '@/server/services/store-context.service';

function parseInput<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    throw new ValidationError(
      'Os filtros de pedidos são inválidos.',
      parsed.error.issues.map((issue) => ({
        field: issue.path.join('.'),
        message: issue.message,
      })),
    );
  }
  return parsed.data;
}

function queryContext(
  context: Awaited<ReturnType<typeof requireActiveStoreContext>>,
): queryService.OrderQueryContext {
  return {
    tenantId: context.session.tenantId,
    storeId: context.store.id,
    timeZone: context.store.timeZone,
    userId: context.session.userId,
    tenantRole: context.session.tenantRole,
    permissionOverrides: context.session.permissionOverrides,
    estimatedTimeMaxMinutes: context.store.settings?.estimatedTimeMaxMinutes ?? 50,
    operationalSlaEnabled: context.store.entitlement?.operationalSlaEnabled ?? false,
    operationalSlaEnabledAt: context.store.entitlement?.operationalSlaEnabledAt ?? null,
  };
}

/** Entregadores que o atendente pode escolher ao despachar. */
export async function getCouriersAction() {
  try {
    const context = await requireActiveStoreContext(Permission.UPDATE_ORDER_STATUS);
    return actionSuccess(await listCouriers(context.session.tenantId, context.store.id));
  } catch (error) {
    return actionError(error);
  }
}

/** Entregas de quem está logado; o serviço confere o papel. */
export async function getOwnDeliveriesAction() {
  try {
    return actionSuccess(await getOwnDeliveries());
  } catch (error) {
    return actionError(error);
  }
}

export async function getOrderQueueAction(rawFilters: unknown) {
  try {
    const filters = parseInput(orderQueueFiltersSchema, rawFilters);
    const context = await requireActiveStoreContext(Permission.VIEW_ORDERS);
    return actionSuccess(await queryService.getOrderQueue(queryContext(context), filters));
  } catch (error) {
    return actionError(error);
  }
}

export async function getOrderBoardSnapshotAction(rawFilters: unknown) {
  try {
    const filters = parseInput(orderBoardFiltersSchema, rawFilters);
    const context = await requireActiveStoreContext(Permission.VIEW_ORDERS);
    return actionSuccess(await queryService.getOrderBoardSnapshot(queryContext(context), filters));
  } catch (error) {
    return actionError(error);
  }
}

export async function getOrderBoardTemporalSummaryAction(rawFilters: unknown) {
  try {
    const filters = parseInput(orderBoardFiltersSchema, rawFilters);
    const context = await requireActiveStoreContext(Permission.VIEW_ORDERS);
    return actionSuccess(
      await queryService.getOrderBoardTemporalSummary(queryContext(context), filters),
    );
  } catch (error) {
    return actionError(error);
  }
}

export async function getOrderBoardLaneAction(rawInput: unknown) {
  try {
    const input = parseInput(orderBoardLaneInputSchema, rawInput);
    const context = await requireActiveStoreContext(Permission.VIEW_ORDERS);
    return actionSuccess(await queryService.getOrderBoardLane(queryContext(context), input));
  } catch (error) {
    return actionError(error);
  }
}

export async function getStaleOrdersAction(rawInput: unknown) {
  try {
    const { limit } = parseInput(staleOrdersInputSchema, rawInput);
    const context = await requireActiveStoreContext(Permission.VIEW_ORDERS);
    return actionSuccess(await queryService.getStaleOrders(queryContext(context), limit));
  } catch (error) {
    return actionError(error);
  }
}

export async function getOrderDetailsAction(rawInput: unknown) {
  try {
    const input = parseInput(orderDetailsInputSchema, rawInput);
    const context = await requireActiveStoreContext(Permission.VIEW_ORDER_DETAILS);
    return actionSuccess(await queryService.getOrderDetails(queryContext(context), input.orderId));
  } catch (error) {
    return actionError(error);
  }
}

export async function getOrderHistoryAction(rawInput: unknown) {
  try {
    const input = parseInput(orderHistoryInputSchema, rawInput);
    const context = await requireActiveStoreContext(Permission.VIEW_ORDER_HISTORY);
    return actionSuccess(
      await queryService.getOrderHistory(queryContext(context), input.orderId, input),
    );
  } catch (error) {
    return actionError(error);
  }
}

export async function getOrderInternalNotesAction(rawInput: unknown) {
  try {
    const input = parseInput(orderInternalNotesInputSchema, rawInput);
    const context = await requireActiveStoreContext(Permission.VIEW_ORDER_HISTORY);
    return actionSuccess(await getOrderInternalNotes(queryContext(context), input.orderId, input));
  } catch (error) {
    return actionError(error);
  }
}

export async function getDailyOrderMetricsAction(rawInput: unknown) {
  try {
    const input = parseInput(dailyMetricsInputSchema, rawInput);
    const context = await requireActiveStoreContext(Permission.VIEW_ORDERS);
    return actionSuccess(
      await queryService.getDailyOrderMetrics(queryContext(context), input.localDate),
    );
  } catch (error) {
    return actionError(error);
  }
}

export async function getActiveOrderCountsAction() {
  try {
    const context = await requireActiveStoreContext(Permission.VIEW_ORDERS);
    return actionSuccess(await queryService.getActiveOrderCounts(queryContext(context)));
  } catch (error) {
    return actionError(error);
  }
}

export async function getNewOrderBadgeCountAction() {
  try {
    const context = await requireActiveStoreContext(Permission.VIEW_ORDERS);
    return actionSuccess(await queryService.getNewOrderBadgeCount(queryContext(context)));
  } catch (error) {
    return actionError(error);
  }
}

export async function getOrderNotificationSignalsAction(rawInput: unknown) {
  try {
    const input = parseInput(orderNotificationSignalsInputSchema, rawInput);
    const context = await requireActiveStoreContext(Permission.VIEW_ORDERS);
    return actionSuccess(
      await queryService.getOrderNotificationSignals(
        queryContext(context),
        input.cursor,
        input.seenEventIds,
      ),
    );
  } catch (error) {
    return actionError(error);
  }
}
