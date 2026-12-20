import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  createMercadoPagoPixOrder,
  MercadoPagoApiError,
  refundMercadoPagoOrder,
  searchMercadoPagoOrders,
} from '@/lib/mercado-pago/client';

const createResponse = {
  id: 'ORD01JTEST',
  external_reference: 'pl_mp_opaque_reference',
  total_amount: '12.34',
  status: 'action_required',
  status_detail: 'waiting_payment',
  transactions: {
    payments: [
      {
        id: 'PAY01JTEST',
        amount: '12.34',
        status: 'action_required',
        status_detail: 'waiting_transfer',
        date_of_expiration: '2026-08-12T18:00:00.000Z',
        payment_method: {
          id: 'pix',
          type: 'bank_transfer',
          qr_code: '000201010212...',
          ticket_url: 'https://www.mercadopago.com.br/payments/123/ticket',
        },
      },
    ],
  },
};

function jsonResponse(body: unknown, status = 200, headers?: HeadersInit) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('cliente Mercado Pago Orders', () => {
  it('reembolsa a order inteira sem corpo, com chave de idempotência e JSON', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(jsonResponse({ id: 'ORD01JTEST', status: 'refunded' }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await refundMercadoPagoOrder({
      accessToken: 'APP_USR-access',
      orderId: 'ORD01JTEST',
      idempotencyKey: 'refund-local-a',
    });

    expect(result).toEqual({ id: 'ORD01JTEST', status: 'refunded' });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toMatch(/\/v1\/orders\/ORD01JTEST\/refund$/u);
    expect(init.method).toBe('POST');
    expect(init.body).toBeUndefined();
    const headers = new Headers(init.headers);
    expect(headers.get('Content-Type')).toBe('application/json');
    expect(headers.get('X-Idempotency-Key')).toBe('refund-local-a');
    expect(headers.get('Authorization')).toBe('Bearer APP_USR-access');
  });

  it('envia o contrato Pix de produção com processamento e expiração', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(createResponse));
    vi.stubGlobal('fetch', fetchMock);

    const result = await createMercadoPagoPixOrder({
      accessToken: 'APP_USR-access',
      idempotencyKey: 'stable-idempotency-key',
      totalAmount: '12.34',
      externalReference: 'pl_mp_opaque_reference',
      payerEmail: 'payer@example.test',
      environment: 'production',
      expiration: 'PT30M',
    });

    expect(result).toMatchObject({
      id: 'ORD01JTEST',
      external_reference: 'pl_mp_opaque_reference',
      total_amount: '12.34',
    });
    expect(fetchMock).toHaveBeenCalledOnce();
    const request = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(JSON.parse(String(request.body))).toEqual({
      type: 'online',
      total_amount: '12.34',
      external_reference: 'pl_mp_opaque_reference',
      processing_mode: 'automatic',
      transactions: {
        payments: [
          {
            amount: '12.34',
            payment_method: { id: 'pix', type: 'bank_transfer' },
            expiration_time: 'PT30M',
          },
        ],
      },
      payer: { email: 'payer@example.test' },
    });
  });

  it('envia o nome no payment_method também no Pix de sandbox, sem expiração', async () => {
    const sandboxResponse = {
      ...createResponse,
      total_amount: '50.00',
      transactions: {
        payments: [{ ...createResponse.transactions.payments[0], amount: '50.00' }],
      },
    };
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(sandboxResponse));
    vi.stubGlobal('fetch', fetchMock);

    await createMercadoPagoPixOrder({
      accessToken: 'APP_USR-access',
      idempotencyKey: 'stable-sandbox-key',
      totalAmount: '50.00',
      externalReference: 'pl_mp_sandbox_reference',
      payerEmail: 'test_payer@example.com',
      environment: 'sandbox',
      expiration: 'PT30M',
      details: { items: [], statementDescriptor: 'BURGER DO ZE' },
    });

    const request = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(JSON.parse(String(request.body))).toEqual({
      type: 'online',
      total_amount: '50.00',
      external_reference: 'pl_mp_sandbox_reference',
      processing_mode: 'automatic',
      transactions: {
        payments: [
          {
            amount: '50.00',
            payment_method: {
              id: 'pix',
              type: 'bank_transfer',
              statement_descriptor: 'BURGER DO ZE',
            },
          },
        ],
      },
      payer: { email: 'test_payer@example.com', first_name: 'APRO' },
    });
  });

  it('guarda só o caminho dos campos recusados quando os detalhes vêm como frases', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            errors: [
              {
                code: 'property_value',
                message: 'Invalid value for property',
                details: ["'$.items[0].external_code' - length must be <= 30, but got 36"],
              },
            ],
          }),
          { status: 400, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );

    const error = await createMercadoPagoPixOrder({
      accessToken: 'APP_USR-access',
      idempotencyKey: 'key-rejected',
      totalAmount: '50.00',
      externalReference: 'pl_mp_reference',
      payerEmail: 'cliente@example.com',
      environment: 'production',
      expiration: 'PT30M',
    }).catch((caught: unknown) => caught);

    expect(error).toMatchObject({
      status: 400,
      code: 'property_value',
      validationIssues: [{ code: 'property_value', path: 'items[0].external_code' }],
    });
  });

  it('em produção envia itens, nome na fatura, comprador e o Device ID no cabeçalho', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(createResponse));
    vi.stubGlobal('fetch', fetchMock);

    await createMercadoPagoPixOrder({
      accessToken: 'APP_USR-access',
      idempotencyKey: 'key-with-details',
      totalAmount: '12.34',
      externalReference: 'pl_mp_reference',
      payerEmail: 'cliente@example.com',
      environment: 'production',
      expiration: 'PT30M',
      details: {
        items: [
          {
            title: 'Batata',
            quantity: 2,
            unitPrice: '6.17',
            categoryId: 'food',
            externalCode: 'p1',
          },
        ],
        statementDescriptor: 'BURGER DO ZE',
        payerFirstName: 'Ana',
        payerLastName: 'Souza',
        payerRegistrationDate: '2026-01-02T03:04:05.000Z',
        deviceSessionId: 'armor.device-123',
      },
    });

    const request = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect((request.headers as Record<string, string>)['X-Meli-Session-Id']).toBe(
      'armor.device-123',
    );
    const body = JSON.parse(String(request.body));
    expect(body.payer).toEqual({
      email: 'cliente@example.com',
      first_name: 'Ana',
      last_name: 'Souza',
    });
    expect(body.items).toEqual([
      {
        title: 'Batata',
        quantity: 2,
        unit_price: '6.17',
        category_id: 'food',
        external_code: 'p1',
      },
    ]);
    expect(body.transactions.payments[0]).toEqual({
      amount: '12.34',
      expiration_time: 'PT30M',
      payment_method: {
        id: 'pix',
        type: 'bank_transfer',
        statement_descriptor: 'BURGER DO ZE',
      },
    });
    expect(body.additional_info).toEqual({ 'payer.registration_date': '2026-01-02T03:04:05.000Z' });
  });

  it('consulta por external_reference com janela temporal codificada', async () => {
    const canonicalOrder = { ...createResponse, user_id: 321 };
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ data: [canonicalOrder] }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await searchMercadoPagoOrders({
      accessToken: 'APP_USR-access',
      externalReference: 'pl_mp_opaque_reference',
      beginDate: new Date('2026-08-12T17:00:00.000Z'),
      endDate: new Date('2026-08-12T18:00:00.000Z'),
    });

    const requestUrl = String(fetchMock.mock.calls[0]?.[0]);
    expect(requestUrl).toContain('/v1/orders?');
    expect(requestUrl).toContain('external_reference=pl_mp_opaque_reference');
    expect(requestUrl).toContain('begin_date=2026-08-12T17%3A00%3A00.000Z');
    expect(result.data[0]).toMatchObject({ id: 'ORD01JTEST', user_id: '321' });
  });

  it('mantém Retry-After ausente como null', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ code: 'rate_limit' }, 429)));

    const error = await createMercadoPagoPixOrder({
      accessToken: 'APP_USR-access',
      idempotencyKey: 'stable-idempotency-key',
      totalAmount: '12.34',
      externalReference: 'pl_mp_opaque_reference',
      payerEmail: 'payer@example.test',
      environment: 'production',
      expiration: 'PT30M',
    }).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(MercadoPagoApiError);
    expect((error as MercadoPagoApiError).retryAfterSeconds).toBeNull();
  });

  it('interpreta Retry-After numérico sem expor o corpo da resposta', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse({ code: 'rate_limit', message: 'conteúdo privado' }, 429, {
          'Retry-After': '3',
        }),
      ),
    );

    const error = await createMercadoPagoPixOrder({
      accessToken: 'APP_USR-access',
      idempotencyKey: 'stable-idempotency-key',
      totalAmount: '12.34',
      externalReference: 'pl_mp_opaque_reference',
      payerEmail: 'payer@example.test',
      environment: 'production',
      expiration: 'PT30M',
    }).catch((caught: unknown) => caught);

    expect((error as MercadoPagoApiError).retryAfterSeconds).toBe(3);
    expect(String(error)).not.toContain('conteúdo privado');
  });

  it('extrai erro de validação aninhado sem expor a resposta bruta', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse(
          {
            errors: [
              {
                code: 'invalid_email_for_sandbox',
                path: 'payer.email',
                message: 'cliente-real@exemplo.com não é permitido',
              },
            ],
          },
          400,
        ),
      ),
    );

    const error = await createMercadoPagoPixOrder({
      accessToken: 'APP_USR-access',
      idempotencyKey: 'stable-idempotency-key',
      totalAmount: '12.34',
      externalReference: 'pl_mp_opaque_reference',
      payerEmail: 'cliente-real@exemplo.com',
      environment: 'production',
      expiration: 'PT30M',
    }).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(MercadoPagoApiError);
    expect(error).toMatchObject({
      code: 'invalid_email_for_sandbox',
      validationIssues: [{ code: 'invalid_email_for_sandbox', path: 'payer.email' }],
    });
    expect(String(error)).not.toContain('cliente-real@exemplo.com');
  });

  it('prioriza a causa específica sobre o envelope unprocessable_content', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse(
          {
            error: 'unprocessable_content',
            message: 'conteúdo bruto do provedor',
            details: [
              {
                code: 'unsupported_properties',
                field: 'currency',
                message: 'propriedade currency não suportada',
              },
            ],
          },
          400,
        ),
      ),
    );

    const error = await createMercadoPagoPixOrder({
      accessToken: 'APP_USR-access',
      idempotencyKey: 'stable-idempotency-key',
      totalAmount: '12.34',
      externalReference: 'pl_mp_opaque_reference',
      payerEmail: 'test_payer@example.com',
      environment: 'production',
      expiration: 'PT30M',
    }).catch((caught: unknown) => caught);

    expect(error).toMatchObject({
      code: 'unsupported_properties',
      validationIssues: [{ code: 'unsupported_properties', path: 'currency' }],
    });
    expect(String(error)).not.toContain('conteúdo bruto do provedor');
    expect(String(error)).not.toContain('currency não suportada');
  });
});
