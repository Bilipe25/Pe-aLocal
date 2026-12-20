'use client';

import Script from 'next/script';

import {
  MERCADO_PAGO_SDK_SRC,
  MERCADO_PAGO_SECURITY_SCRIPT_SRC,
} from '@/lib/mercado-pago/device-session';

type MercadoPagoConstructor = new (publicKey: string, options?: { locale?: string }) => unknown;

/**
 * Carrega, só quando há Pix automático, o SDK MercadoPago.js V2 (iniciado com a
 * chave pública) e o script de segurança do Mercado Pago, que cria
 * window.MP_DEVICE_SESSION_ID. Esse Device ID vai no cabeçalho
 * X-Meli-Session-Id. Se algum falhar, o Pix segue normalmente.
 */
export function MercadoPagoDeviceScript({ publicKey }: { publicKey?: string }) {
  return (
    <>
      <Script
        id="mercado-pago-security"
        src={MERCADO_PAGO_SECURITY_SCRIPT_SRC}
        strategy="afterInteractive"
        // O script lê o atributo `view` para saber em que tela está.
        {...{ view: 'checkout' }}
      />
      {publicKey ? (
        <Script
          id="mercado-pago-sdk"
          src={MERCADO_PAGO_SDK_SRC}
          strategy="afterInteractive"
          onReady={() => {
            const scope = window as Window & {
              MercadoPago?: MercadoPagoConstructor;
              __pedidolocalMercadoPago?: unknown;
            };
            if (!scope.MercadoPago || scope.__pedidolocalMercadoPago) return;
            try {
              scope.__pedidolocalMercadoPago = new scope.MercadoPago(publicKey, {
                locale: 'pt-BR',
              });
            } catch {
              // Sem SDK o Pix segue normalmente.
            }
          }}
        />
      ) : null}
    </>
  );
}
