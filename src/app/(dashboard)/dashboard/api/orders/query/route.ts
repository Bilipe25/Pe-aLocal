import { getKdsSnapshotAction } from '@/features/kds/actions';
import {
  getActiveOrderCountsAction,
  getCouriersAction,
  getDailyOrderMetricsAction,
  getNewOrderBadgeCountAction,
  getOrderBoardLaneAction,
  getOrderBoardSnapshotAction,
  getOrderBoardTemporalSummaryAction,
  getOrderDetailsAction,
  getOrderHistoryAction,
  getOrderInternalNotesAction,
  getOrderNotificationSignalsAction,
  getOrderQueueAction,
  getOwnDeliveriesAction,
  getStaleOrdersAction,
} from '@/features/orders/query-actions';
import {
  claimNextPrintAction,
  dismissPrintAlertAction,
  finishPrintAction,
  getPrintAlertsAction,
  printManuallyAction,
  reservePosTicketAction,
} from '@/features/printing/actions';
import { isDeployedRuntime } from '@/server/runtime-environment';

/**
 * POST /dashboard/api/orders/query
 *
 * Leituras da Central de pedidos e da Tela da cozinha fora da fila de Server Actions. O Next.js
 * executa as Server Actions de uma aba uma de cada vez: com o polling do quadro
 * passando por elas, "Aceitar pedido" esperava na fila atrás das leituras.
 * Aqui as leituras correm em paralelo e as ações de status seguem sozinhas.
 *
 * As funções chamadas são as mesmas das Server Actions, com a mesma validação
 * de entrada, sessão e permissão.
 */
const QUERIES = {
  activeOrderCounts: () => getActiveOrderCountsAction(),
  couriers: () => getCouriersAction(),
  dailyOrderMetrics: getDailyOrderMetricsAction,
  kdsSnapshot: getKdsSnapshotAction,
  newOrderBadgeCount: () => getNewOrderBadgeCountAction(),
  orderBoardLane: getOrderBoardLaneAction,
  orderBoardSnapshot: getOrderBoardSnapshotAction,
  orderBoardTemporalSummary: getOrderBoardTemporalSummaryAction,
  orderDetails: getOrderDetailsAction,
  orderHistory: getOrderHistoryAction,
  orderInternalNotes: getOrderInternalNotesAction,
  orderNotificationSignals: getOrderNotificationSignalsAction,
  orderQueue: getOrderQueueAction,
  ownDeliveries: () => getOwnDeliveriesAction(),
  staleOrders: getStaleOrdersAction,
  // Fila de impressão: grava, mas roda em segundo plano e não pode segurar as ações da tela.
  printAlerts: () => getPrintAlertsAction(),
  printClaim: claimNextPrintAction,
  printDismiss: dismissPrintAlertAction,
  printFinish: finishPrintAction,
  printManual: printManuallyAction,
  printPosTicket: reservePosTicketAction,
} satisfies Record<string, (input: unknown) => Promise<unknown>>;

export type OrderQueryName = keyof typeof QUERIES;
export type OrderQueryResult<K extends OrderQueryName> = Awaited<ReturnType<(typeof QUERIES)[K]>>;

const MAX_BODY_BYTES = 16_384;
const PRIVATE_HEADERS = { 'Cache-Control': 'private, no-store, max-age=0' };

function reject(status: number, message: string) {
  return Response.json(
    { success: false, error: { code: 'VALIDATION_ERROR', message } },
    { status, headers: PRIVATE_HEADERS },
  );
}

export async function POST(request: Request) {
  // Mesma origem: o painel usa cookie de sessão, então outra origem não pode ler por aqui.
  if (request.headers.get('sec-fetch-site') === 'cross-site') {
    return reject(403, 'Requisição inválida.');
  }
  const origin = request.headers.get('origin');
  if (
    (isDeployedRuntime() && !origin) ||
    (origin && new URL(origin).origin !== new URL(request.url).origin)
  ) {
    return reject(403, 'Origem inválida.');
  }
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
    return reject(415, 'Conteúdo inválido.');
  }

  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > MAX_BODY_BYTES) {
    return reject(413, 'Conteúdo muito grande.');
  }

  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return reject(400, 'Conteúdo inválido.');
  }
  const query = body && typeof body === 'object' ? (body as { query?: unknown }).query : undefined;
  if (typeof query !== 'string' || !Object.hasOwn(QUERIES, query)) {
    return reject(400, 'Consulta desconhecida.');
  }

  const input = (body as { input?: unknown }).input;
  const result = await QUERIES[query as OrderQueryName](input);
  return Response.json(result, { headers: PRIVATE_HEADERS });
}
