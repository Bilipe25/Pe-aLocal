'use client';

import { useEffect, useEffectEvent, useRef } from 'react';
import { createPortal } from 'react-dom';

import { qrSvg } from '@/lib/qr/qr-download';

export interface DiningTableCardStore {
  name: string;
  logoUrl: string | null;
  /** Cor principal do cardápio; nula quando a loja ainda não personalizou. */
  color: string | null;
}

/** Em milímetros porque o CSS não conhece “A6” e ignoraria a regra inteira. */
const PAGE_SIZE = { A4: '210mm 297mm', A6: '105mm 148mm' } as const;

const LOGO_TIMEOUT_MS = 3_000;

function logosReady(root: HTMLElement) {
  const loading = [...root.querySelectorAll('img')].map((image) =>
    image.decode().catch(() => {
      // Um logo que não carrega não pode impedir a impressão do QR.
      image.remove();
    }),
  );
  return Promise.race([
    Promise.all(loading),
    new Promise((resolve) => window.setTimeout(resolve, LOGO_TIMEOUT_MS)),
  ]);
}

/**
 * Placas das mesas. Ficam direto no `body`, fora do painel, porque o navegador
 * só respeita o tamanho da página quando o conteúdo não está posicionado por cima.
 */
export function DiningTablePrint({
  tables,
  store,
  siteOrigin,
  format,
  onDone,
}: {
  tables: ReadonlyArray<{ id: string; label: string; publicToken: string }>;
  store: DiningTableCardStore;
  siteOrigin: string;
  /** A4 leva quatro placas por folha; A6 é uma placa por página. */
  format: 'A4' | 'A6';
  onDone: () => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const finish = useEffectEvent(onDone);

  useEffect(() => {
    let active = true;
    const done = () => finish();
    window.addEventListener('afterprint', done);
    void logosReady(rootRef.current!).then(() => {
      if (active) window.print();
    });
    return () => {
      active = false;
      window.removeEventListener('afterprint', done);
    };
  }, []);

  return createPortal(
    <div ref={rootRef} className="dining-print-root" data-format={format} aria-hidden="true">
      <style>{`@media print { @page { size: ${PAGE_SIZE[format]}; margin: 0; } }`}</style>
      {tables.map((table) => (
        <article
          key={table.id}
          className="dining-print-card"
          style={store.color ? { borderTopColor: store.color } : undefined}
        >
          {store.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- impressão usa o arquivo original, sem carregamento tardio
            <img src={store.logoUrl} alt="" />
          ) : null}
          <p>{store.name}</p>
          <h3 data-long={table.label.length > 24}>{table.label}</h3>
          <div
            dangerouslySetInnerHTML={{
              __html: qrSvg(`${siteOrigin}/q/${encodeURIComponent(table.publicToken)}`, 4),
            }}
          />
          <strong>Escaneie para pedir</strong>
          <span>Cardápio, pedido e acompanhamento no seu celular.</span>
        </article>
      ))}
    </div>,
    document.body,
  );
}
