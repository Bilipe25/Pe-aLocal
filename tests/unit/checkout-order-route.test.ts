import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { POST } from '@/app/api/storefront/[storeSlug]/checkout/order/route';
import { sendOrder } from '@/lib/checkout/send-order';
import { createStepTimer } from '@/lib/step-timer';

const mocks = vi.hoisted(() => ({ createOrderAction: vi.fn() }));
vi.mock('@/features/orders/actions', () => ({ createOrderAction: mocks.createOrderAction }));

const send = (body: unknown, headers: Record<string, string> = {}, storeSlug = 'burger-do-ze') =>
  POST(
    new Request(`https://loja.test/api/storefront/${storeSlug}/checkout/order`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'https://loja.test', ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
    { params: Promise.resolve({ storeSlug }) },
  );
const created = { success: true, data: { publicToken: 'token', orderNumber: 7 } };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.createOrderAction.mockResolvedValue(created);
});
afterEach(() => vi.unstubAllGlobals());

describe('rota de envio do pedido', () => {
  it('cria o pedido e responde sem deixar cópia em cache', async () => {
    const response = await send({ order: { items: [] }, payment: { deviceSessionId: 'x' } });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(created);
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(mocks.createOrderAction).toHaveBeenCalledExactlyOnceWith(
      'burger-do-ze',
      { items: [] },
      { deviceSessionId: 'x' },
    );
  });

  it('entrega a recusa do pedido com os detalhes, para o cliente ver o novo valor', async () => {
    const refused = {
      success: false,
      error: { code: 'QUOTE_CHANGED', message: 'Mudou.', details: [{ quote: { total: 10 } }] },
    };
    mocks.createOrderAction.mockResolvedValue(refused);
    const response = await send({ order: {} });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(refused);
  });

  it.each([
    ['outro site', {}, { origin: 'https://golpe.test' }],
    ['outro site pelo navegador', {}, { 'sec-fetch-site': 'cross-site' }],
    ['formulário', {}, { 'content-type': 'text/plain' }],
    ['texto quebrado', '{', {}],
    ['corpo gigante', { order: 'x'.repeat(257 * 1_024) }, {}],
  ])('recusa %s sem criar pedido', async (_name, body, headers) => {
    const response = await send(body, headers as Record<string, string>);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ success: false });
    expect(mocks.createOrderAction).not.toHaveBeenCalled();
  });
});

describe('envio pelo celular', () => {
  it('manda o pedido para a rota da loja e devolve a resposta', async () => {
    const fetchMock = vi.fn(async () => Response.json(created));
    vi.stubGlobal('fetch', fetchMock);
    expect(await sendOrder('loja', { items: [] }, {})).toEqual(created);
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      '/api/storefront/loja/checkout/order',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it.each([
    ['página de erro', () => new Response('<html>', { status: 502 })],
    ['resposta estranha', () => Response.json({ ok: true })],
  ])('%s vira falha, nunca "enviado"', async (_name, answer) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => answer()),
    );
    await expect(sendOrder('loja', {}, {})).rejects.toThrow();
  });
});

it('soma o tempo de uma etapa repetida', () => {
  let now = 0;
  const timer = createStepTimer(() => now);
  now = 10;
  timer.mark('quote');
  now = 25;
  timer.mark('order');
  now = 30;
  timer.mark('quote');
  expect(timer.steps).toEqual({ quote: 15, order: 15 });
});
