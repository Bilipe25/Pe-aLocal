import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

import { GET, POST } from '@/app/(dashboard)/dashboard/api/notifications/route';
import { TenantAccessError } from '@/server/errors';

const STORE = '4da03571-bffd-45ef-8c44-20686c487838';
const ID = '7c0a2f1e-7a51-4a35-9a0b-3a7b5f1f0c11';
const URL_BASE = 'http://localhost/dashboard/api/notifications';

const mocks = vi.hoisted(() => ({
  access: vi.fn(),
  summary: vi.fn(),
  open: vi.fn(),
  openOrder: vi.fn(),
  readAll: vi.fn(),
  signal: vi.fn(),
}));
vi.mock('@/server/auth', () => ({ requireTenantStoreAccess: mocks.access }));
vi.mock('@/lib/pusher/server', () => ({ triggerNotificationsChanged: mocks.signal }));
vi.mock('@/server/services/store-notification.service', () => ({
  areStoreNotificationsEnabled: () =>
    (process.env.STORE_NOTIFICATIONS_ENABLED as string) === 'true',
  getNotificationSummary: mocks.summary,
  listNotifications: vi.fn(),
  markAllNotificationsRead: mocks.readAll,
  openNotification: mocks.open,
  openOrder: mocks.openOrder,
}));

const get = (query: string) => GET(new NextRequest(`${URL_BASE}?${query}`));
const post = (body: unknown, headers: Record<string, string> = {}) =>
  POST(new Request(URL_BASE, { method: 'POST', body: JSON.stringify(body), headers }));

describe('rota de notificações', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('STORE_NOTIFICATIONS_ENABLED', 'true');
    mocks.access.mockResolvedValue({
      session: { tenantId: 't', userId: 'u', tenantRole: 'OWNER', permissionOverrides: {} },
      store: { id: STORE },
    });
    mocks.summary.mockResolvedValue({ unread: 1 });
  });
  afterEach(() => vi.unstubAllEnvs());

  it('com a chave desligada, não consulta nada', async () => {
    vi.stubEnv('STORE_NOTIFICATIONS_ENABLED', 'false');
    expect((await get(`view=summary&storeId=${STORE}`)).status).toBe(404);
    expect(mocks.access).not.toHaveBeenCalled();
  });

  it('trocar a loja no endereço não abre a loja de outro', async () => {
    mocks.access.mockRejectedValue(new TenantAccessError());
    const response = await get(`view=summary&storeId=${STORE}`);
    expect(response.status).toBe(403);
    expect(mocks.summary).not.toHaveBeenCalled();
  });

  it('usa a loja e a pessoa da sessão e não guarda em cache', async () => {
    const response = await get(`view=summary&storeId=${STORE}&userId=outro&tenantId=outro`);
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(mocks.summary).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: 't', storeId: STORE, userId: 'u' }),
    );
  });

  it('recusa outra origem e dados inválidos', async () => {
    const open = { action: 'open', storeId: STORE, id: ID };
    expect((await post(open, { origin: 'https://outro.exemplo' })).status).toBe(400);
    expect((await post(open, { 'sec-fetch-site': 'cross-site' })).status).toBe(400);
    expect((await post({ ...open, id: 'x' })).status).toBe(400);
    expect((await get('view=list')).status).toBe(400);
    expect(mocks.open).not.toHaveBeenCalled();
  });

  it('avisa os outros aparelhos só na primeira abertura do pedido', async () => {
    mocks.open.mockResolvedValueOnce({ state: 'open', href: '/x', orderOpened: true });
    const response = await post({ action: 'open', storeId: STORE, id: ID });
    expect(((await response.json()) as { data: unknown }).data).toEqual({
      state: 'open',
      href: '/x',
    });
    expect(mocks.signal).toHaveBeenCalledExactlyOnceWith(STORE);

    mocks.open.mockResolvedValueOnce({ state: 'open', href: '/x', orderOpened: false });
    await post({ action: 'open', storeId: STORE, id: ID });
    expect(mocks.signal).toHaveBeenCalledOnce();
  });

  it('pedido aberto pela Central avisa os outros aparelhos só na primeira vez', async () => {
    const command = { action: 'order-opened', storeId: STORE, orderId: ID };
    mocks.openOrder.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    expect((await post(command)).status).toBe(200);
    expect((await post(command)).status).toBe(200);
    expect(mocks.openOrder).toHaveBeenCalledWith(expect.objectContaining({ userId: 'u' }), ID);
    expect(mocks.signal).toHaveBeenCalledExactlyOnceWith(STORE);
    expect((await post({ ...command, orderId: 'x' })).status).toBe(400);
  });
});
