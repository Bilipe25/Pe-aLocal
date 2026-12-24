import { beforeEach, describe, expect, it, vi } from 'vitest';

import { servingGroup, tableShortLabel, tableTitle, waiterTableState } from '@/domain/waiter-table';
import {
  createDeviceOrders,
  draftFor,
  flushQueue,
  moveDraft,
  queueDraft,
  RESEND_WINDOW_MS,
  retryQueued,
  reviewQueued,
  saveDraft,
  type DeviceStorage,
  type DraftLine,
} from '@/features/waiter/device-orders';

const KEY = 'garcom';
const table = { sessionId: 'mesa-a', tableLabel: 'Mesa 1' };
const line = (label: string): DraftLine => ({
  lineId: label,
  productId: label,
  quantity: 1,
  notes: '',
  optionIds: [],
  label,
  details: [],
  displayPrice: 1_000,
});

/** Guarda em memória, sem depender do `localStorage` do ambiente. */
function memory(): DeviceStorage {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
}

describe('itens guardados no aparelho do garçom', () => {
  let storage: DeviceStorage;
  let store: ReturnType<typeof createDeviceOrders>;
  const sent = { success: true as const, data: { orderNumber: 7, created: true } };
  const add = (label: string, sessionId = table.sessionId) =>
    saveDraft(store, sessionId, (draft) => ({ ...draft, lines: [...draft.lines, line(label)] }));

  beforeEach(() => {
    storage = memory();
    store = createDeviceOrders(KEY, () => storage);
  });

  it('toque duplo em enviar cria um envio só', () => {
    add('X-Bacon');
    expect(queueDraft(store, table)).not.toBeNull();
    expect(queueDraft(store, table)).toBeNull();
    expect(store.read().queue).toHaveLength(1);
  });

  it('sem internet guarda, sobrevive a recarregar e reenvia com a mesma chave', async () => {
    add('X-Bacon');
    const id = queueDraft(store, table);
    const send = vi.fn().mockRejectedValue(new Error('offline'));
    await flushQueue(store, send, vi.fn());
    expect(store.read().queue).toMatchObject([{ id, status: 'WAITING' }]);

    const reopened = createDeviceOrders(KEY, () => storage);
    send.mockResolvedValue(sent);
    const onSent = vi.fn();
    await flushQueue(reopened, send, onSent);
    expect(send.mock.calls.map(([order]) => order.id)).toEqual([id, id]);
    expect(onSent).toHaveBeenCalledOnce();
    expect(reopened.read().queue).toEqual([]);
  });

  it('manda na ordem e para no primeiro sem resposta', async () => {
    add('Primeiro');
    queueDraft(store, table);
    add('Segundo');
    queueDraft(store, table);
    const send = vi.fn().mockRejectedValue(new Error('offline'));
    await flushQueue(store, send, vi.fn());
    expect(send).toHaveBeenCalledOnce();
    expect(send.mock.calls[0]![0].lines[0].label).toBe('Primeiro');
  });

  it('depois de 10 minutos pergunta antes de mandar', async () => {
    add('X-Bacon');
    const id = queueDraft(store, table, 0)!;
    const send = vi.fn().mockResolvedValue(sent);
    const later = RESEND_WINDOW_MS + 1;
    await flushQueue(store, send, vi.fn(), () => later);
    expect(send).not.toHaveBeenCalled();
    expect(store.read().queue[0]!.status).toBe('ASK');
    retryQueued(store, id, later);
    await flushQueue(store, send, vi.fn(), () => later);
    expect(send).toHaveBeenCalledOnce();
  });

  it('envio recusado não some: volta para corrigir, junto do que já foi montado', async () => {
    add('Acabou');
    const id = queueDraft(store, table)!;
    await flushQueue(
      store,
      async () => ({
        success: false,
        error: { code: 'BUSINESS_RULE_ERROR', message: 'Acabou hoje.' },
      }),
      vi.fn(),
    );
    expect(store.read().queue).toMatchObject([{ status: 'FAILED', message: 'Acabou hoje.' }]);
    add('Novo');
    reviewQueued(store, id);
    expect(store.read().queue).toEqual([]);
    expect(draftFor(store.read(), 'mesa-a').lines.map((item) => item.label)).toEqual([
      'Acabou',
      'Novo',
    ]);
  });

  it('sessão expirada ou erro do servidor mantém o envio esperando', async () => {
    add('X-Bacon');
    queueDraft(store, table);
    for (const code of ['AUTHENTICATION_ERROR', 'INTERNAL_ERROR'] as const) {
      await flushQueue(
        store,
        async () => ({ success: false, error: { code, message: '' } }),
        vi.fn(),
      );
      expect(store.read().queue[0]!.status).toBe('WAITING');
    }
  });

  it('mesa juntada leva os itens não enviados', () => {
    add('A');
    add('B', 'mesa-b');
    moveDraft(store, 'mesa-a', 'mesa-b');
    expect(draftFor(store.read(), 'mesa-a').lines).toEqual([]);
    expect(draftFor(store.read(), 'mesa-b').lines).toHaveLength(2);
  });

  it('funciona mesmo quando o aparelho não deixa guardar', () => {
    store = createDeviceOrders(KEY, () => {
      throw new Error('bloqueado');
    });
    add('X-Bacon');
    expect(store.isPersisted()).toBe(false);
    expect(draftFor(store.read(), 'mesa-a').lines).toHaveLength(1);
  });
});

describe('situação da mesa e da comanda', () => {
  const base = { open: true, merged: false, readyItems: 0, newOrders: 0, requests: [] };
  it('mostra primeiro o mais urgente', () => {
    expect(waiterTableState({ ...base, open: false })).toBe('FREE');
    expect(waiterTableState(base)).toBe('OCCUPIED');
    expect(waiterTableState({ ...base, requests: ['BILL'] })).toBe('BILL');
    expect(waiterTableState({ ...base, requests: ['BILL'], readyItems: 1 })).toBe('READY');
    expect(waiterTableState({ ...base, merged: true })).toBe('MERGED');
  });

  it('item entregue fica em "Já servido" mesmo com o pedido na cozinha', () => {
    expect(servingGroup('PREPARING', new Date())).toBe('SERVED');
    expect(servingGroup('PREPARING', null)).toBe('KITCHEN');
    expect(servingGroup('READY', null)).toBe('READY');
    expect(servingGroup('PENDING', null)).toBe('WAITING_ACCEPT');
    expect(servingGroup('CANCELLED', null)).toBeNull();
  });

  it('escreve o nome da mesa sem repetir', () => {
    expect([tableTitle('4'), tableTitle('Mesa 4'), tableTitle('Varanda')]).toEqual([
      'Mesa 4',
      'Mesa 4',
      'Varanda',
    ]);
    expect(tableShortLabel('Mesa 4')).toBe('4');
  });
});
