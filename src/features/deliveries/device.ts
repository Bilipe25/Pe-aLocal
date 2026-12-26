import type { Request } from './commands';
import type { CourierView } from '@/server/services/courier-view';
export const prefix = 'courier:v1:';
export type Waiting = Request & { error?: string; number?: number };
export function clearCourierDevice() {
  try {
    sessionStorage.removeItem(prefix + 'route');
    for (const key of Object.keys(localStorage))
      if (key.startsWith(prefix)) localStorage.removeItem(key);
  } catch {}
}
export function saveRoute(key: string, view: CourierView) {
  sessionStorage.setItem(prefix + 'route', key);
  if (!view.shift || view.shift.closing || !view.route.length) {
    localStorage.removeItem(key);
    return;
  }
  localStorage.setItem(
    key,
    JSON.stringify({ expires: Date.now() + 12 * 3600000, shift: view.shift.id, route: view.route }),
  );
}
export function readQueue(key: string): Waiting[] {
  return JSON.parse(localStorage.getItem(key) ?? '[]');
}
export async function drain(key: string, send: (item: Waiting) => Promise<string | undefined>) {
  while (true) {
    const item = readQueue(key)[0];
    if (!item || item.error) return;
    const error = await send(item);
    const latest = readQueue(key);
    if (latest[0]?.id !== item.id) return;
    if (error) latest[0] = { ...item, error };
    else latest.shift();
    localStorage.setItem(key, JSON.stringify(latest));
    if (error) return;
  }
}
