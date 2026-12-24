import { actionError, actionSuccess, type ActionResult } from '@/server/errors';
import { isDeployedRuntime } from '@/server/runtime-environment';
import {
  resolveServiceRequestAs,
  transferDiningSessionAs,
} from '@/server/services/dining-table-session.service';
import * as bill from '@/server/services/table-bill.service';
import * as waiter from '@/server/services/waiter.service';
import type { WaiterActor } from '@/server/services/waiter.service';

/**
 * POST /dashboard/api/waiter
 *
 * Tudo o que a tela do garçom lê e grava. Fora das Server Actions porque elas
 * andam em fila (uma leitura lenta seguraria o envio) e porque os itens guardados
 * no aparelho precisam chegar mesmo depois de uma atualização do sistema.
 *
 * Cada chamada confere sessão, loja, papel e permissão em `requireWaiter`.
 */
const ACTIONS = {
  snapshot: (actor: WaiterActor) => waiter.getWaiterSnapshot(actor),
  session: waiter.getWaiterSession,
  menu: (actor: WaiterActor) => waiter.getWaiterMenu(actor),
  shift: (actor: WaiterActor) => waiter.getWaiterShift(actor),
  open: waiter.openTable,
  guests: waiter.setTableGuests,
  assume: waiter.assumeTable,
  send: waiter.sendItems,
  serve: waiter.serveItems,
  accept: waiter.acceptTableOrder,
  cancelItem: waiter.cancelSentItem,
  merge: waiter.mergeTables,
  transfer: transferDiningSessionAs,
  resolveRequest: resolveServiceRequestAs,
  updateBill: bill.updateTableBill,
  requestBill: bill.requestTableBill,
  pay: bill.registerTablePayment,
  cancelPayment: bill.cancelTablePayment,
  close: waiter.closeTable,
  // A entrada chega sem confiança: cada serviço valida com o próprio esquema.
} satisfies Record<string, (actor: WaiterActor, input: never) => Promise<unknown>>;

export type WaiterAction = keyof typeof ACTIONS;
export type WaiterActionInput<K extends WaiterAction> = Parameters<(typeof ACTIONS)[K]>[1];
export type WaiterActionResult<K extends WaiterAction> = ActionResult<
  Awaited<ReturnType<(typeof ACTIONS)[K]>>
>;

const MAX_BODY_BYTES = 65_536;
const PRIVATE_HEADERS = { 'Cache-Control': 'private, no-store, max-age=0' };

function reject(status: number, message: string) {
  return Response.json(
    { success: false, error: { code: 'VALIDATION_ERROR', message } },
    { status, headers: PRIVATE_HEADERS },
  );
}

export async function POST(request: Request) {
  // Mesma origem: a tela usa cookie de sessão, então outro site não pode chamar por aqui.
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
  let body: { action?: unknown; storeId?: unknown; input?: unknown } | null;
  try {
    body = JSON.parse(text);
  } catch {
    return reject(400, 'Conteúdo inválido.');
  }
  const action = body?.action;
  const storeId = body?.storeId;
  if (typeof action !== 'string' || !Object.hasOwn(ACTIONS, action)) {
    return reject(400, 'Ação desconhecida.');
  }
  if (typeof storeId !== 'string') return reject(400, 'Loja não informada.');

  try {
    const actor = await waiter.requireWaiter(storeId);
    const run = ACTIONS[action as WaiterAction] as (
      actor: WaiterActor,
      input: unknown,
    ) => Promise<unknown>;
    return Response.json(actionSuccess(await run(actor, body?.input)), {
      headers: PRIVATE_HEADERS,
    });
  } catch (error) {
    return Response.json(actionError(error), { headers: PRIVATE_HEADERS });
  }
}
