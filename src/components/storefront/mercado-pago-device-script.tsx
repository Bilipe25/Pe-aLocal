'use client';

import Script from 'next/script';

import { MERCADO_PAGO_SECURITY_SCRIPT_SRC } from '@/lib/mercado-pago/device-session';

/** Carrega o script de segurança do Mercado Pago só quando há Pix automático. */
export function MercadoPagoDeviceScript() {
  return (
    <Script
      id="mercado-pago-security"
      src={MERCADO_PAGO_SECURITY_SCRIPT_SRC}
      strategy="afterInteractive"
      // O script lê o atributo `view` para saber em que tela está.
      {...{ view: 'checkout' }}
    />
  );
}
