import { beforeEach, describe, expect, it, vi } from 'vitest';

import { labeledQrSvg } from '@/lib/qr/qr-download';
import { deleteDiningTable, reorderDiningTables } from '@/server/services/dining-table.service';

const mocks = vi.hoisted(() => ({ transaction: vi.fn() }));
vi.mock('@/server/database/client', () => ({ getDb: () => ({ $transaction: mocks.transaction }) }));
vi.mock('@/server/auth', () => ({
  requireTenantStoreAccess: vi.fn().mockResolvedValue({
    session: { tenantId: 'tenant-a', userId: 'user-a' },
    store: { id: 'store-a' },
  }),
}));

const first = '11111111-1111-4111-8111-111111111111';
const second = '22222222-2222-4222-8222-222222222222';

describe('exclusão e ordem das mesas', () => {
  const tx = {
    $executeRaw: vi.fn(),
    storeDiningTable: { findFirst: vi.fn(), findMany: vi.fn(), deleteMany: vi.fn() },
    auditLog: { create: vi.fn() },
  };
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.transaction.mockImplementation((run: (client: typeof tx) => unknown) => run(tx));
    tx.auditLog.create.mockResolvedValue({ id: 'audit' });
    tx.storeDiningTable.findFirst.mockResolvedValue({ label: 'Mesa 01', version: 3 });
    tx.storeDiningTable.findMany.mockResolvedValue([{ id: first }, { id: second }]);
  });

  it('exclui só na loja atual e apenas mesa sem pedido nem atendimento', async () => {
    tx.storeDiningTable.deleteMany.mockResolvedValue({ count: 1 });
    await deleteDiningTable('store-a', { tableId: first, expectedVersion: 3 });
    expect(tx.storeDiningTable.deleteMany).toHaveBeenCalledWith({
      where: {
        id: first,
        tenantId: 'tenant-a',
        storeId: 'store-a',
        version: 3,
        orders: { none: {} },
        sessions: { none: {} },
      },
    });
    expect(tx.auditLog.create).toHaveBeenCalledOnce();
  });

  it('orienta a desativar quando a mesa já tem histórico', async () => {
    tx.storeDiningTable.deleteMany.mockResolvedValue({ count: 0 });
    await expect(
      deleteDiningTable('store-a', { tableId: first, expectedVersion: 3 }),
    ).rejects.toThrow(/Desative a mesa/);
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });

  it('recusa a ordem quando a lista de mesas mudou', async () => {
    await expect(reorderDiningTables('store-a', { tableIds: [first] })).rejects.toThrow();
    expect(tx.$executeRaw).toHaveBeenCalledOnce();
    await reorderDiningTables('store-a', { tableIds: [second, first] });
    expect(tx.$executeRaw).toHaveBeenCalledTimes(3);
  });
});

it('grava o nome da mesa no arquivo do QR, com a margem recomendada', () => {
  const svg = labeledQrSvg('https://example.org/q/x', 'Mesa <1> & "2"', 'Loja');
  const document = new DOMParser().parseFromString(svg, 'image/svg+xml');
  expect(document.querySelector('parsererror')).toBeNull();
  expect(document.querySelector('text')?.textContent).toBe('Mesa <1> & "2"');
  // O primeiro módulo escuro começa depois de quatro módulos brancos.
  expect(document.querySelector('path')?.getAttribute('d')).toMatch(/^M4 4/);
});
