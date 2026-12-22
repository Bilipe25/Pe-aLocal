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
} from '@/features/orders/query-schemas';
import { actionError, actionSuccess, ValidationError } from '@/server/errors';
import { Permission } from '@/server/permissions';
import * as queryService from '@/server/services/order-query.service';
import { getOrderTicket } from '@/server/services/order-ticket.service';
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
    estimatedTimeMaxMinutes: context.store.settings?.estimatedTimeMaxMinutes ?? 50,
    operationalSlaEnabled: context.store.entitlement?.operationalSlaEnabled ?? false,
    operationalSlaEnabledAt: context.store.entitlement?.operationalSlaEnabledAt ?? null,
  };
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

export async function getOrderDetailsAction(rawInput: unknown) {
  try {
    const input = parseInput(orderDetailsInputSchema, rawInput);
    const context = await requireActiveStoreContext(Permission.VIEW_ORDER_DETAILS);
    return actionSuccess(await queryService.getOrderDetails(queryContext(context), input.orderId));
  } catch (error) {
    return actionError(error);
  }
}

/** Dados da comanda para impressão no navegador. */
export async function getOrderTicketAction(rawInput: unknown) {
  try {
    const input = parseInput(orderDetailsInputSchema, rawInput);
    const context = await requireActiveStoreContext(Permission.VIEW_ORDER_DETAILS);
    return actionSuccess(
      await getOrderTicket(
        {
          tenantId: context.session.tenantId,
          storeId: context.store.id,
          storeName: context.store.name,
          timeZone: context.store.timeZone,
          tenantRole: context.session.tenantRole,
        },
        input.orderId,
      ),
    );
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
