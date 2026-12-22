'use client';

import { useEffect, useSyncExternalStore } from 'react';

import { runOrderQuery } from '@/features/orders/query-client';
import type { ClaimPrintResult } from '@/types/order-printing';

import { orderTicketSheets } from './print-order';
import { readPrintStation, rememberPrintStation, subscribePrintStation } from './print-station';
import { printThermal } from './thermal-print';

/** Imprimir no instante em que a página abre às vezes trava o Chrome e nada sai. */
const START_DELAY_MS = 6_000;
const POLL_MS = 10_000;
const PAUSED_POLL_MS = 60_000;
const FINISH_ATTEMPTS = 3;

function wait(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    if (signal.aborted) return resolve();
    const done = () => {
      window.clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const timer = window.setTimeout(done, ms);
    signal.addEventListener('abort', done);
  });
}

async function printClaim(
  claim: Extract<ClaimPrintResult, { state: 'PRINT' }>,
  storeId: string,
  stationId: string,
) {
  // Uma via por vez, cada uma com a sua confirmação: se a segunda travar, só ela vira aviso.
  for (const copy of claim.copies) {
    const printed = await printThermal(
      orderTicketSheets(claim.ticket, [copy]),
      claim.paperWidth,
      `Pedido ${claim.ticket.orderNumber}`,
    ).catch(() => false);
    const input = { storeId, stationId, orderId: claim.ticket.id, copy, printed };
    // Sem a confirmação, a via só aparece em "Conferir impressão"; nunca sai de novo sozinha.
    for (let attempt = 0; attempt < FINISH_ATTEMPTS; attempt += 1) {
      const saved = await runOrderQuery('printFinish', input).catch(() => null);
      if (saved?.success) break;
    }
  }
}

export async function runAutoPrint(storeId: string, stationId: string, signal: AbortSignal) {
  await wait(START_DELAY_MS, signal);
  while (!signal.aborted) {
    const result = await runOrderQuery('printClaim', { storeId, stationId }).catch(() => null);
    const claim = result?.success ? result.data : null;
    if (claim?.state === 'PRINT') {
      // Mesmo que a tela mude agora, o que foi reservado precisa sair.
      await printClaim(claim, storeId, stationId);
      continue;
    }
    if (claim?.state === 'NOT_STATION') {
      rememberPrintStation(storeId, null);
      return;
    }
    await wait(claim?.state === 'IDLE' ? POLL_MS : PAUSED_POLL_MS, signal);
  }
}

/** Imprime sozinho as comandas da loja, só no computador escolhido e numa aba só. */
export function AutoPrintAgent({ storeId }: { storeId: string }) {
  const stationId = useSyncExternalStore(
    subscribePrintStation,
    () => readPrintStation(storeId),
    () => null,
  );

  useEffect(() => {
    if (!stationId) return;
    const controller = new AbortController();
    const run = () => runAutoPrint(storeId, stationId, controller.signal);
    if (navigator.locks) {
      navigator.locks
        .request(`pedidolocal:print-station:${storeId}`, { signal: controller.signal }, run)
        .catch(() => undefined);
    } else {
      void run();
    }
    return () => controller.abort();
  }, [storeId, stationId]);

  return null;
}
