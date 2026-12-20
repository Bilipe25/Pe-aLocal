import { describe, expect, it } from 'vitest';

import {
  STORE_FEATURE_DEFINITIONS,
  isStoreFeatureAvailable,
} from '@/domain/entitlements/store-features';
import {
  createPkceChallenge,
  decryptCredential,
  encryptCredential,
} from '@/lib/mercado-pago/crypto';
import {
  mercadoPagoExpandedOrderWebhookSchema,
  mercadoPagoWebhookSchema,
} from '@/lib/mercado-pago/schemas';
import {
  validateMercadoPagoSignature,
  verifyMercadoPagoSignature,
} from '@/lib/mercado-pago/signature';
import { mapMercadoPagoOrderStatus } from '@/lib/mercado-pago/status-mapper';

function base64(bytes: Uint8Array) {
  return btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''));
}

async function hmacHex(secret: string, value: string) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const digest = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(value)));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

describe('Mercado Pago core', () => {
  it('gera PKCE S256 conforme o vetor oficial', async () => {
    await expect(createPkceChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).resolves.toBe(
      'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
    );
  });

  it('criptografa com AES-GCM e vincula a credencial ao AAD', async () => {
    const key = base64(crypto.getRandomValues(new Uint8Array(32)));
    const encrypted = await encryptCredential('segredo', key, 'tenant:store:access:1');

    await expect(decryptCredential(encrypted, key, 'tenant:store:access:1')).resolves.toBe(
      'segredo',
    );
    await expect(
      decryptCredential(encrypted, key, 'outro-tenant:store:access:1'),
    ).rejects.toBeDefined();
  });

  it('valida assinatura com o id original ou em minúsculas e rejeita timestamp muito antigo', async () => {
    const secret = 'webhook-secret';
    const requestId = 'request-1';
    const dataId = 'ORDER-123';
    const now = Date.now();
    const ts = String(Math.floor(now / 1_000));
    const manifest = `id:${dataId};request-id:${requestId};ts:${ts};`;
    const signature = `ts=${ts},v1=${await hmacHex(secret, manifest)}`;
    const lowerCaseManifest = `id:${dataId.toLowerCase()};request-id:${requestId};ts:${ts};`;
    const lowerCaseSignature = `ts=${ts},v1=${await hmacHex(secret, lowerCaseManifest)}`;

    await expect(
      validateMercadoPagoSignature({ signature, requestId, dataId, secret, now }),
    ).resolves.toBe(true);
    await expect(
      verifyMercadoPagoSignature({
        signature: lowerCaseSignature,
        requestId,
        dataId,
        secret,
        now,
      }),
    ).resolves.toEqual({ valid: true, idCasing: 'lowercase' });
    await expect(
      verifyMercadoPagoSignature({ signature, requestId, dataId, secret, now }),
    ).resolves.toEqual({ valid: true, idCasing: 'original' });
    // Reentrega 15 minutos depois continua válida.
    await expect(
      validateMercadoPagoSignature({ signature, requestId, dataId, secret, now: now + 900_000 }),
    ).resolves.toBe(true);
    await expect(
      validateMercadoPagoSignature({
        signature,
        requestId,
        dataId,
        secret,
        now: now + 86_401_000,
      }),
    ).resolves.toBe(false);
    await expect(
      verifyMercadoPagoSignature({
        signature,
        requestId,
        dataId,
        secret,
        now: now + 86_401_000,
      }),
    ).resolves.toEqual({ valid: false, reason: 'EXPIRED_TIMESTAMP' });
    await expect(
      verifyMercadoPagoSignature({
        signature,
        requestId,
        dataId,
        secret: 'outro-segredo',
        now,
      }),
    ).resolves.toEqual({ valid: false, reason: 'HMAC_MISMATCH' });
  });

  it('mantém status desconhecido em revisão e nunca o promove a pago', () => {
    expect(mapMercadoPagoOrderStatus('processed', 'accredited')).toBe('PAID');
    expect(mapMercadoPagoOrderStatus('action_required', 'waiting_payment')).toBe('PENDING');
    expect(mapMercadoPagoOrderStatus('charged_back', 'settled')).toBe('CHARGED_BACK');
    expect(mapMercadoPagoOrderStatus('processed', 'something_new')).toBe('REVIEW');
  });

  it('reconhece o Pix vencido pelos pares da tabela oficial', () => {
    expect(mapMercadoPagoOrderStatus('canceled', 'expired')).toBe('EXPIRED');
    expect(mapMercadoPagoOrderStatus('failed', 'expired')).toBe('EXPIRED');
    expect(mapMercadoPagoOrderStatus('expired', 'expired')).toBe('EXPIRED');
    expect(mapMercadoPagoOrderStatus('canceled', 'canceled')).toBe('CANCELLED');
    expect(mapMercadoPagoOrderStatus('failed', 'failed')).toBe('FAILED');
    expect(mapMercadoPagoOrderStatus('processed', 'partially_refunded')).toBe('PARTIALLY_REFUNDED');
  });

  it('lê só os campos usados do webhook e descarta o resto', () => {
    const webhook = {
      id: 42,
      live_mode: false,
      type: 'order',
      action: 'order.action_required',
      user_id: 10,
      application_id: 76506430185983,
      api_version: 'v1',
      date_created: '2026-08-17T22:37:39.000Z',
      data: { id: 'order-1' },
    };
    expect(mercadoPagoWebhookSchema.parse(webhook)).toMatchObject({
      id: '42',
      type: 'order',
      user_id: '10',
      application_id: '76506430185983',
    });
    const extra = mercadoPagoWebhookSchema.safeParse({
      ...webhook,
      token: 'ignorado',
      items: [{ title: 'Pizza' }],
    });
    expect(extra.success).toBe(true);
    expect(extra.data).not.toHaveProperty('token');
    expect(extra.data).not.toHaveProperty('items');
  });

  it('aceita a variante expandida de uma notificação Orders com campos novos', () => {
    const webhook = {
      action: 'order.processed',
      api_version: 'v1',
      application_id: 'test-application-id',
      data: {
        currency_id: 'BRL',
        external_reference: 'opaque-reference',
        id: 'ORDTST01ABC',
        status: 'processed',
        status_detail: 'accredited',
        total_amount: '50.00',
        total_paid_amount: '50.00',
        transactions: { payments: [{}] },
        type: 'online',
        version: 2,
      },
      date_created: '2026-08-19T14:51:04.521013205Z',
      live_mode: false,
      type: 'order',
      user_id: '3610124436',
    };

    expect(mercadoPagoExpandedOrderWebhookSchema.safeParse(webhook).success).toBe(true);
    const withRefund = mercadoPagoExpandedOrderWebhookSchema.safeParse({
      ...webhook,
      access_token: 'forjado',
      data: { ...webhook.data, total_refunded_amount: '10.00', refunds: [{}] },
    });
    expect(withRefund.success).toBe(true);
    expect(withRefund.data).not.toHaveProperty('access_token');
    // Sem os campos de uma order real continua sendo tratada como sondagem.
    const probeData: Partial<typeof webhook.data> = { ...webhook.data };
    delete probeData.currency_id;
    delete probeData.total_amount;
    expect(
      mercadoPagoExpandedOrderWebhookSchema.safeParse({ ...webhook, data: probeData }).success,
    ).toBe(false);
  });
});

describe('store feature definitions', () => {
  const flags = {
    onlinePaymentsEnabled: true,
    operationalSlaEnabled: true,
    kdsEnabled: true,
    advancedReportsEnabled: true,
    orderPrintingEnabled: true,
    dineInQrEnabled: true,
    combosPromotionsEnabled: true,
  };

  it('expõe somente recursos realmente implementados como disponíveis', () => {
    expect(isStoreFeatureAvailable(flags, 'onlinePayments')).toBe(true);
    expect(isStoreFeatureAvailable(flags, 'operationalSla')).toBe(true);
    expect(isStoreFeatureAvailable(flags, 'kds')).toBe(true);
    expect(isStoreFeatureAvailable(flags, 'advancedReports')).toBe(true);
    expect(STORE_FEATURE_DEFINITIONS.orderPrinting.implementationStatus).toBe('COMING_SOON');
  });
});
