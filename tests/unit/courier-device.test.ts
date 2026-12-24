import { beforeEach, expect, it, vi } from 'vitest';
import {
  clearCourierDevice,
  drain,
  readQueue,
  saveRoute,
  type Waiting,
} from '@/features/deliveries/device';
import { cents } from '@/features/deliveries/commands';
import type { CourierView } from '@/server/services/courier-view';
const key = 'courier:v1:t:u:s';
const queue = key + ':queue';
const items: Waiting[] = ['a', 'b'].map((id) => ({
  id,
  storeId: 's',
  body: {
    kind: 'issue',
    orderId: id,
    version: 1,
    assignedAt: new Date().toISOString(),
    reason: 'Ninguém atendeu',
    note: 'Portão fechado',
  },
}));
beforeEach(() => {
  const storage = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem(k: string, v: string) {
      storage.set(k, v);
      Object.assign(this, { [k]: v });
    },
    removeItem(k: string) {
      storage.delete(k);
      Reflect.deleteProperty(this, k);
    },
  });
  localStorage.setItem(queue, JSON.stringify(items));
});
it('interrupção antes do recibo mantém a fila e repete a mesma chave em ordem', async () => {
  const calls: string[] = [];
  const send = async (i: Waiting) => {
    calls.push(i.id);
    if (calls.length === 1) throw Error('offline');
    return undefined;
  };
  await expect(drain(queue, send)).rejects.toThrow('offline');
  expect(readQueue(queue)).toHaveLength(2);
  await drain(queue, send);
  expect(calls).toEqual(['a', 'a', 'b']);
  expect(readQueue(queue)).toEqual([]);
});
it('recusa mantém o motivo e os dados, sem ultrapassar o envio bloqueado', async () => {
  await drain(queue, async () => 'Entrega trocada');
  expect(readQueue(queue)[0]).toMatchObject({
    error: 'Entrega trocada',
    body: { note: 'Portão fechado' },
  });
  expect(readQueue(queue)[1]?.id).toBe('b');
});
it('limpa os dados da rota ao concluir e apaga o escopo no logout', () => {
  const view = { shift: { id: 'shift' }, route: [{ phone: '9999' }] } as unknown as CourierView;
  saveRoute(key, view);
  expect(localStorage.getItem(key)).toContain('9999');
  saveRoute(key, { ...view, route: [] });
  expect(localStorage.getItem(key)).toBeNull();
  saveRoute(key, view);
  clearCourierDevice();
  expect(localStorage.getItem(key)).toBeNull();
  expect(readQueue(queue)).toHaveLength(0);
});
it('lê centavos com vírgula ou ponto e rejeita entradas inválidas', () => {
  expect(['56,90', '56.9', '100', '-3', '1.005', ''].map(cents)).toEqual([
    5690, 5690, 10000, -1, -1, -1,
  ]);
});
