import type {
  WaiterAction,
  WaiterActionInput,
  WaiterActionResult,
} from '@/app/(dashboard)/dashboard/api/waiter/route';

const ENDPOINT = '/dashboard/api/waiter';
const READ_TIMEOUT_MS = 12_000;
/**
 * Desistir aqui não cancela a gravação no servidor: repetir cedo demais faz as duas
 * disputarem a mesma mesa e nenhuma terminar. Sem internet, a falha é imediata.
 */
const WRITE_TIMEOUT_MS = 45_000;
const READS: ReadonlySet<WaiterAction> = new Set(['snapshot', 'session', 'menu', 'shift']);

/** O servidor não respondeu: pode não ter recebido, ou a resposta se perdeu. */
export class WaiterOfflineError extends Error {
  constructor() {
    super('Sem conexão com o servidor. Confira a internet e tente de novo.');
    this.name = 'WaiterOfflineError';
  }
}

/** Fala com a rota do garçom. Falha de rede vira `WaiterOfflineError`; regra volta no resultado. */
export async function callWaiter<K extends WaiterAction>(
  storeId: string,
  action: K,
  input?: WaiterActionInput<K>,
  signal?: AbortSignal,
): Promise<WaiterActionResult<K>> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  const timer = setTimeout(abort, READS.has(action) ? READ_TIMEOUT_MS : WRITE_TIMEOUT_MS);
  signal?.addEventListener('abort', abort);
  try {
    const response = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, storeId, input }),
      credentials: 'same-origin',
      cache: 'no-store',
      signal: controller.signal,
    });
    // Sessão vencida: o middleware manda para o login em vez de responder.
    if (response.redirected && new URL(response.url).pathname === '/login') {
      return {
        success: false,
        error: { code: 'AUTHENTICATION_ERROR', message: 'Sua sessão expirou. Entre de novo.' },
      } as WaiterActionResult<K>;
    }
    const result = (await response.json()) as WaiterActionResult<K> | null;
    if (!result || typeof result !== 'object' || !('success' in result)) {
      throw new WaiterOfflineError();
    }
    return result;
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new WaiterOfflineError();
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}
