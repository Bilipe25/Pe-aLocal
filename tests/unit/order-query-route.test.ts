import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getOrderBoardSnapshotAction: vi.fn(),
  getNewOrderBadgeCountAction: vi.fn(),
  getKdsSnapshotAction: vi.fn(),
}));

vi.mock('@/features/kds/actions', () => ({ getKdsSnapshotAction: mocks.getKdsSnapshotAction }));

vi.mock('@/features/orders/query-actions', () => ({
  getActiveOrderCountsAction: vi.fn(),
  getDailyOrderMetricsAction: vi.fn(),
  getNewOrderBadgeCountAction: mocks.getNewOrderBadgeCountAction,
  getOrderBoardLaneAction: vi.fn(),
  getOrderBoardSnapshotAction: mocks.getOrderBoardSnapshotAction,
  getOrderBoardTemporalSummaryAction: vi.fn(),
  getOrderDetailsAction: vi.fn(),
  getOrderHistoryAction: vi.fn(),
  getOrderInternalNotesAction: vi.fn(),
  getOrderNotificationSignalsAction: vi.fn(),
  getOrderQueueAction: vi.fn(),
  getOrderTicketAction: vi.fn(),
  getStaleOrdersAction: vi.fn(),
}));

vi.mock('@/server/runtime-environment', () => ({ isDeployedRuntime: () => true }));

import { POST } from '@/app/(dashboard)/dashboard/api/orders/query/route';

const URL_ = 'https://painel.example.com/dashboard/api/orders/query';

function request(body: unknown, headers: Record<string, string> = {}) {
  return new Request(URL_, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: 'https://painel.example.com',
      ...headers,
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

describe('POST /dashboard/api/orders/query', () => {
  beforeEach(() => vi.clearAllMocks());

  it('repassa a consulta para a mesma função da Server Action', async () => {
    const result = { success: true, data: { lanes: [] } };
    mocks.getOrderBoardSnapshotAction.mockResolvedValue(result);

    const response = await POST(
      request({ query: 'orderBoardSnapshot', input: { date: '2026-12-16' } }),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toContain('no-store');
    expect(await response.json()).toEqual(result);
    expect(mocks.getOrderBoardSnapshotAction).toHaveBeenCalledWith({ date: '2026-12-16' });
  });

  it('chama consultas sem entrada sem repassar dados do corpo', async () => {
    mocks.getNewOrderBadgeCountAction.mockResolvedValue({ success: true, data: 3 });
    const response = await POST(request({ query: 'newOrderBadgeCount', input: { x: 1 } }));
    expect(await response.json()).toEqual({ success: true, data: 3 });
    expect(mocks.getNewOrderBadgeCountAction).toHaveBeenCalledWith();
  });

  it.each([
    ['consulta desconhecida', { query: 'deleteEverything' }, {}, 400],
    ['herança do objeto', { query: 'toString' }, {}, 400],
    ['outra origem', { query: 'orderBoardSnapshot' }, { origin: 'https://evil.example' }, 403],
    ['cross-site', { query: 'orderBoardSnapshot' }, { 'sec-fetch-site': 'cross-site' }, 403],
    ['tipo de conteúdo', { query: 'orderBoardSnapshot' }, { 'content-type': 'text/plain' }, 415],
    ['JSON inválido', '{', {}, 400],
  ])('recusa %s', async (_label, body, headers, status) => {
    const response = await POST(request(body, headers as Record<string, string>));
    expect(response.status).toBe(status);
    expect(mocks.getOrderBoardSnapshotAction).not.toHaveBeenCalled();
  });

  it('exige origem no ambiente publicado', async () => {
    const response = await POST(
      new Request(URL_, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ query: 'orderBoardSnapshot' }),
      }),
    );
    expect(response.status).toBe(403);
  });

  it('lê a cozinha fora da fila de ações, para a loja que a tela mostra', async () => {
    mocks.getKdsSnapshotAction.mockResolvedValue({ success: true, data: { total: 0 } });
    const response = await POST(request({ query: 'kdsSnapshot', input: { storeId: 'store-a' } }));
    expect(await response.json()).toEqual({ success: true, data: { total: 0 } });
    expect(mocks.getKdsSnapshotAction).toHaveBeenCalledWith({ storeId: 'store-a' });
  });
});
