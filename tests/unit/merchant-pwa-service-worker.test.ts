import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import vm from 'node:vm';

import { describe, expect, it, vi } from 'vitest';

function worker() {
  const handlers = new Map<string, (event: Record<string, unknown>) => void>();
  const registration = { showNotification: vi.fn().mockResolvedValue(undefined) };
  const workerNavigator = {
    setAppBadge: vi.fn().mockResolvedValue(undefined),
    clearAppBadge: vi.fn().mockResolvedValue(undefined),
  };
  const self = {
    location: { origin: 'https://pedidolocal.test' },
    registration,
    navigator: workerNavigator,
    clients: { claim: vi.fn(), matchAll: vi.fn().mockResolvedValue([]), openWindow: vi.fn() },
    skipWaiting: vi.fn(),
    addEventListener: vi.fn((type: string, handler: (event: Record<string, unknown>) => void) =>
      handlers.set(type, handler),
    ),
  };
  vm.runInNewContext(readFileSync(resolve(process.cwd(), 'public/sw.js'), 'utf8'), {
    self,
    caches: { open: vi.fn(), keys: vi.fn(), delete: vi.fn(), match: vi.fn() },
    fetch: vi.fn(),
    Request,
    Response,
    URL,
    Set,
    Promise,
    Error,
  });
  return { handlers, registration, workerNavigator };
}

describe('Merchant Push no Service Worker', () => {
  it('aplica alerta persistente e badge agregado', async () => {
    const { handlers, registration, workerNavigator } = worker();
    const waitUntil = vi.fn();
    handlers.get('push')?.({
      data: {
        json: () => ({
          notification: {
            title: 'Novo pedido #184',
            body: 'R$ 67,90 â€¢ Entrega â€¢ 4 itens',
            tag: 'merchant-order-hash',
            renotify: true,
            requireInteraction: true,
            actions: [{ action: 'open-order', title: 'Abrir pedido' }],
          },
          pedidolocal: {
            schemaVersion: 1,
            audience: 'merchant',
            type: 'new-order',
            relativeUrl:
              '/dashboard/orders/open?store=00000000-0000-4000-8000-000000000001&order=00000000-0000-4000-8000-000000000002',
            pendingActionableCount: 2,
          },
        }),
      },
      waitUntil,
    });
    await waitUntil.mock.calls[0][0];
    expect(registration.showNotification).toHaveBeenCalledWith(
      'Novo pedido #184',
      expect.objectContaining({ renotify: true, requireInteraction: true }),
    );
    expect(workerNavigator.setAppBadge).toHaveBeenCalledWith(2);
  });

  it('preserva badge administrativo em Push consumidor', async () => {
    const { handlers, workerNavigator } = worker();
    const waitUntil = vi.fn();
    handlers.get('push')?.({
      data: {
        json: () => ({
          notification: { title: 'Loja', body: 'Pedido confirmado', tag: 'tag' },
          pedidolocal: {
            schemaVersion: 1,
            audience: 'consumer',
            badgeMode: 'preserve',
            relativeUrl: '/loja/order/00000000-0000-4000-8000-000000000001',
          },
        }),
      },
      waitUntil,
    });
    await waitUntil.mock.calls[0][0];
    expect(workerNavigator.setAppBadge).not.toHaveBeenCalled();
    expect(workerNavigator.clearAppBadge).not.toHaveBeenCalled();
  });

  it('preserva o badge ao clicar em um reminder Merchant', async () => {
    const { handlers, registration, workerNavigator } = worker();
    const pushWaitUntil = vi.fn();
    handlers.get('push')?.({
      data: {
        json: () => ({
          notification: {
            title: 'Atenção ao pedido #184',
            body: 'Este pedido está há 4 min sem aceite.',
            tag: 'merchant-order-hash',
          },
          pedidolocal: {
            schemaVersion: 1,
            audience: 'merchant',
            type: 'new-order',
            reminderStage: 'CRITICAL',
            relativeUrl:
              '/dashboard/orders/open?store=00000000-0000-4000-8000-000000000001&order=00000000-0000-4000-8000-000000000002',
            pendingActionableCount: 1,
          },
        }),
      },
      waitUntil: pushWaitUntil,
    });
    await pushWaitUntil.mock.calls[0][0];
    const options = registration.showNotification.mock.calls[0][1];
    const clickWaitUntil = vi.fn();
    handlers.get('notificationclick')?.({
      notification: { close: vi.fn(), data: options.data },
      waitUntil: clickWaitUntil,
    });
    await clickWaitUntil.mock.calls[0][0];

    expect(workerNavigator.setAppBadge).toHaveBeenCalledWith(1);
    expect(workerNavigator.clearAppBadge).not.toHaveBeenCalled();
  });

  it('mostra o chamado da mesa e só abre o Salão de uma loja válida', async () => {
    const { handlers, registration } = worker();
    const push = async (relativeUrl: string) => {
      const waitUntil = vi.fn();
      handlers.get('push')?.({
        data: {
          json: () => ({
            notification: { title: 'Mesa 04 chamou a equipe', body: 'Pizzaria' },
            pedidolocal: {
              schemaVersion: 1,
              audience: 'merchant',
              type: 'dining-request',
              relativeUrl,
            },
          }),
        },
        waitUntil,
      });
      await waitUntil.mock.calls[0][0];
    };

    const base = '/dashboard/dining-room/open?store=';
    await push(`${base}00000000-0000-4000-8000-000000000001`);
    expect(registration.showNotification).toHaveBeenLastCalledWith(
      'Mesa 04 chamou a equipe',
      expect.objectContaining({ body: 'Pizzaria' }),
    );
    await push(`${base}nao-e-uuid`);
    expect(registration.showNotification).toHaveBeenLastCalledWith(
      'PedidoLocal',
      expect.objectContaining({ tag: 'pedidolocal-order-update' }),
    );
  });

  it('mostra o alerta de pagamento online e só aceita a tela de Pagamentos da loja', async () => {
    const { handlers, registration } = worker();
    const push = async (relativeUrl: string) => {
      const waitUntil = vi.fn();
      handlers.get('push')?.({
        data: {
          json: () => ({
            notification: {
              title: 'Pizzaria: atenção ao pagamento online',
              body: 'Conta desconectada',
            },
            pedidolocal: {
              schemaVersion: 1,
              audience: 'merchant',
              type: 'payment-alert',
              relativeUrl,
            },
          }),
        },
        waitUntil,
      });
      await waitUntil.mock.calls[0][0];
    };

    await push('/dashboard/stores/00000000-0000-4000-8000-000000000001/payments');
    expect(registration.showNotification).toHaveBeenLastCalledWith(
      'Pizzaria: atenção ao pagamento online',
      expect.objectContaining({ body: 'Conta desconectada' }),
    );

    await push('/dashboard/stores/nao-e-uuid/payments');
    expect(registration.showNotification).toHaveBeenLastCalledWith(
      'PedidoLocal',
      expect.objectContaining({ tag: 'pedidolocal-order-update' }),
    );
  });

  it('mostra o aviso da mensalidade e só abre Plano e cobrança ou a fatura', async () => {
    const { handlers, registration } = worker();
    const push = async (relativeUrl: string) => {
      const waitUntil = vi.fn();
      handlers.get('push')?.({
        data: {
          json: () => ({
            notification: { title: 'Sua fatura vence hoje', body: 'Pizzaria' },
            pedidolocal: { schemaVersion: 1, audience: 'merchant', type: 'billing', relativeUrl },
          }),
        },
        waitUntil,
      });
      await waitUntil.mock.calls[0][0];
      return registration.showNotification.mock.lastCall?.[0];
    };
    const invoice = '/dashboard/plan/invoices/00000000-0000-4000-8000-000000000001';
    expect(await push(invoice)).toBe('Sua fatura vence hoje');
    expect(await push('/dashboard/plan')).toBe('Sua fatura vence hoje');
    expect(await push('/dashboard/plan/invoices/nao-e-uuid')).toBe('PedidoLocal');
    expect(await push('/dashboard/plan?x=1')).toBe('PedidoLocal');
    expect(await push('/dashboard/stores')).toBe('PedidoLocal');
  });
});
