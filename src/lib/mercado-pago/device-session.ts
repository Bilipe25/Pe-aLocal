/**
 * SDK MercadoPago.js V2 e script de segurança, que cria o Device ID do
 * comprador (window.MP_DEVICE_SESSION_ID). O Device ID ajuda a análise de
 * risco a aprovar o Pix. É opcional: sem ele o pedido segue normalmente.
 */
export const MERCADO_PAGO_SDK_SRC = 'https://sdk.mercadopago.com/js/v2';
export const MERCADO_PAGO_SECURITY_SCRIPT_SRC = 'https://www.mercadopago.com/v2/security.js';

const DEVICE_SESSION_ID_PATTERN = /^[A-Za-z0-9._:-]{8,512}$/;

export function parseMercadoPagoDeviceSessionId(value: unknown): string | undefined {
  return typeof value === 'string' && DEVICE_SESSION_ID_PATTERN.test(value) ? value : undefined;
}

export function readMercadoPagoDeviceSessionId(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  return parseMercadoPagoDeviceSessionId(
    (window as Window & { MP_DEVICE_SESSION_ID?: unknown }).MP_DEVICE_SESSION_ID,
  );
}
