// Recibos de uso único na aba e sacola atuais. Nenhum identificador de visitante.
const pending = new Map<string, Set<Promise<void>>>();
const key = (scope: string) => 'banner-taps:' + scope;

function send(slug: string, body: unknown) {
  return fetch('/api/storefront/' + encodeURIComponent(slug) + '/banner-events', {
    method: 'POST',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    keepalive: true,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(5000),
  });
}
type SavedTap = { tag: string; receipt: string };
function read(k: string): SavedTap[] {
  const list: unknown = JSON.parse(sessionStorage.getItem(k) ?? '[]');
  return Array.isArray(list)
    ? list.filter((x) => typeof x?.tag === 'string' && typeof x?.receipt === 'string').slice(-12)
    : [];
}
export function recordBannerTap(
  slug: string,
  scope: string,
  card: { id: string; metricsTag?: string },
  table: boolean,
) {
  const tag = card.metricsTag;
  if (!tag) return;
  const k = key(scope);
  const tasks = pending.get(k) ?? new Set<Promise<void>>();
  pending.set(k, tasks);
  const task = (async () => {
    const response = await send(slug, {
      type: 'tap',
      bannerId: card.id,
      tag: card.metricsTag,
      table,
    });
    if (!response.ok || response.status === 204) return;
    const { receipt } = (await response.json()) as { receipt?: unknown };
    if (typeof receipt === 'string')
      sessionStorage.setItem(
        k,
        JSON.stringify([...read(k).filter((t) => t.tag !== tag), { tag, receipt }].slice(-12)),
      );
  })()
    .catch(() => {})
    .finally(() => {
      tasks.delete(task);
      if (!tasks.size) pending.delete(k);
    });
  tasks.add(task);
}

export function reportBannerOrder(slug: string, scope: string, token: string) {
  const k = key(scope);
  void (async () => {
    const tasks = pending.get(k);
    if (tasks) await Promise.all(tasks);
    const receipts = read(k).map((t) => t.receipt);
    if (!receipts.length) return;
    sessionStorage.removeItem(k);
    await send(slug, { type: 'order', receipts, token });
  })().catch(() => {
    /* Telemetria opcional, inclusive com armazenamento bloqueado. */
  });
}
