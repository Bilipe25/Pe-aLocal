const BUSY_RETRY_DELAY_MS = 1_200;

/**
 * Busca uma cotação e, se o servidor responder que está sem folga (503), tenta
 * mais uma vez antes de mostrar erro. A cotação só lê dados, então repetir é
 * seguro; o cliente não precisa tocar em "Recalcular valores".
 */
export async function fetchQuote(url: string, init: RequestInit): Promise<Response> {
  const response = await fetch(url, init);
  if (response.status !== 503 || init.signal?.aborted) return response;
  await new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, BUSY_RETRY_DELAY_MS);
    init.signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });
  if (init.signal?.aborted) return response;
  return fetch(url, init);
}
