'use client';

import * as Dialog from '@radix-ui/react-dialog';
import { Check, Copy, Download, ExternalLink, MessageCircle, QrCode, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { downloadBlob, downloadQrPng, qrSvg, safeFilename } from '@/lib/qr/qr-download';
import { cn } from '@/lib/utils';

interface StoreShareCardProps {
  storeName: string;
  storeUrl: string;
  /** `compact`: só os botões, para o menu do celular. */
  variant?: 'settings' | 'card' | 'compact' | 'overview';
  className?: string;
}

async function copyText(value: string) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value);
      return;
    } catch {
      // A permissão de clipboard pode estar indisponível neste navegador.
    }
  }
  // Navegadores sem Clipboard API (ou fora de https).
  const textarea = document.createElement('textarea');
  textarea.value = value;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  try {
    if (!document.execCommand('copy')) throw new Error('Clipboard indisponível');
  } finally {
    textarea.remove();
  }
}

/** Link público do cardápio com copiar, abrir e QR Code para imprimir. */
export function StoreShareCard({
  storeName,
  storeUrl,
  variant = 'card',
  className,
}: StoreShareCardProps) {
  const [copied, setCopied] = useState(false);
  const copyTimeout = useRef<number | null>(null);
  const svg = useMemo(() => qrSvg(storeUrl), [storeUrl]);
  const displayUrl = storeUrl.replace(/^https?:\/\//, '');
  const filename = `cardapio-${safeFilename(storeName, 'loja')}`;

  useEffect(
    () => () => {
      if (copyTimeout.current !== null) window.clearTimeout(copyTimeout.current);
    },
    [],
  );

  async function handleCopy() {
    try {
      await copyText(storeUrl);
      setCopied(true);
      if (variant !== 'settings') toast.success('Link do cardápio copiado.');
      if (copyTimeout.current !== null) window.clearTimeout(copyTimeout.current);
      copyTimeout.current = window.setTimeout(() => setCopied(false), 2_000);
    } catch {
      toast.error('Não foi possível copiar. Selecione o link e copie manualmente.');
    }
  }

  const qrAction = (
    <Dialog.Root>
      <Dialog.Trigger asChild>
        <Button
          type="button"
          variant="outline"
          className={variant === 'overview' ? 'overview-button flex-1 px-2' : undefined}
        >
          {variant === 'settings' ? (
            <>
              <MessageCircle aria-hidden="true" />
              Compartilhar cardápio
            </>
          ) : (
            <>
              <QrCode aria-hidden="true" />
              QR Code
            </>
          )}
        </Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="panel-backdrop bg-tinta/50 fixed inset-0 z-50" />
        <Dialog.Content className="panel-motion bg-surface fixed top-1/2 left-1/2 z-50 max-h-[90dvh] w-[min(92vw,24rem)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl p-5 shadow-lg focus:outline-none">
          <div className="flex items-start justify-between gap-3">
            <div>
              <Dialog.Title className="text-text-primary text-lg font-bold">
                QR Code do cardápio
              </Dialog.Title>
              <Dialog.Description className="text-text-secondary mt-1 text-sm">
                Imprima e deixe no balcão, na embalagem ou no panfleto.
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <Button variant="ghost" size="icon" aria-label="Fechar QR Code">
                <X aria-hidden="true" />
              </Button>
            </Dialog.Close>
          </div>
          <div
            className="mx-auto mt-4 aspect-square w-full max-w-64 rounded-lg bg-white p-2 [&_svg]:h-full [&_svg]:w-full"
            role="img"
            aria-label={`QR Code que abre ${displayUrl}`}
            dangerouslySetInnerHTML={{ __html: svg }}
          />
          <p className="text-text-secondary mt-3 text-center text-sm break-all">{displayUrl}</p>
          <div className="mt-4 grid grid-cols-2 gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                downloadBlob(svg, 'image/svg+xml', `${filename}.svg`);
                toast.success('Download do QR Code em SVG iniciado.');
              }}
            >
              <Download aria-hidden="true" /> SVG
            </Button>
            <Button
              type="button"
              onClick={() =>
                void downloadQrPng(svg, `${filename}.png`)
                  .then(() => toast.success('Download do QR Code em PNG iniciado.'))
                  .catch(() => toast.error('Não foi possível gerar o PNG.'))
              }
            >
              <Download aria-hidden="true" /> PNG
            </Button>
          </div>
          {variant === 'settings' && (
            <Button asChild className="mt-4 w-full">
              <a
                href={
                  'https://wa.me/?text=' +
                  encodeURIComponent('Conheça o cardápio de ' + storeName + ' ' + storeUrl)
                }
                target="_blank"
                rel="noopener noreferrer"
              >
                Compartilhar no WhatsApp
              </a>
            </Button>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );

  const actions = (
    <div className="grid grid-cols-3 gap-1 [&_a]:min-h-11 [&_a]:px-1 max-sm:[&_a]:h-16 max-sm:[&_a]:flex-col [&_button]:min-h-11 [&_button]:px-1 max-sm:[&_button]:h-16 max-sm:[&_button]:flex-col">
      <Button type="button" variant="outline" onClick={() => void handleCopy()}>
        {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
        {copied ? 'Copiado' : 'Copiar'}
      </Button>
      <Button asChild variant="outline">
        <a href={storeUrl} target="_blank" rel="noreferrer">
          <ExternalLink aria-hidden="true" /> Abrir
        </a>
      </Button>
      {qrAction}
    </div>
  );

  if (variant === 'settings')
    return (
      <div className="border-border flex flex-wrap items-center gap-2 border-t py-3 max-[370px]:[&_button]:w-full max-sm:[&_button]:min-h-11 max-sm:[&_button]:grow max-sm:[&_button]:px-2 max-sm:[&_svg]:hidden">
        <a
          href={storeUrl}
          target="_blank"
          rel="noreferrer"
          className="text-brand-700 mr-auto block min-w-0 text-sm underline max-sm:w-full max-sm:py-2 max-sm:wrap-anywhere sm:flex-1 sm:truncate"
          title={storeUrl}
        >
          <span className="sm:hidden">
            Ver cardápio ↗<span className="max-[370px]:hidden"> · </span>
            <br className="min-[371px]:hidden" />
          </span>
          {displayUrl}
        </a>
        <Button type="button" aria-live="polite" variant="outline" onClick={handleCopy}>
          {copied ? <Check /> : <Copy />}
          <span key={String(copied)} className="copy-result inline-grid">
            <span aria-hidden="true" className="invisible col-start-1 row-start-1">
              Copiar link
            </span>
            <span className="col-start-1 row-start-1">{copied ? 'Copiado' : 'Copiar link'}</span>
          </span>
        </Button>
        {qrAction}
      </div>
    );
  if (variant === 'overview') {
    return (
      <section className={cn('overview-card p-4', className)} aria-labelledby="store-share-title">
        <h2 id="store-share-title" className="overview-section-title">
          Divulgue seu cardápio
        </h2>
        <p className="text-text-secondary mt-0.5 mb-3 text-[13px] leading-[18px]">
          Mande no WhatsApp, coloque no Instagram ou imprima o QR Code.
        </p>
        <div className="border-border bg-surface-tertiary flex min-h-12 items-center gap-2 rounded-lg border py-px pr-1 pl-3.5">
          <input
            aria-label="Link do cardápio"
            readOnly
            value={displayUrl}
            title={storeUrl}
            className="min-h-11 min-w-0 flex-1 truncate bg-transparent text-[15px]"
            onFocus={(event) => event.currentTarget.select()}
          />
          <Button
            type="button"
            variant="outline"
            className="overview-button overview-copy-button"
            onClick={() => void handleCopy()}
          >
            {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
            {copied ? 'Copiado' : 'Copiar'}
          </Button>
        </div>
        <div className="overview-share-actions mt-2.5 flex flex-wrap gap-2">
          <Button asChild variant="outline" className="overview-button flex-[1.4] px-2">
            <a
              href={`https://wa.me/?text=${encodeURIComponent(storeUrl)}`}
              target="_blank"
              rel="noreferrer"
            >
              <MessageCircle aria-hidden="true" /> Enviar no WhatsApp
            </a>
          </Button>
          {qrAction}
        </div>
      </section>
    );
  }

  if (variant === 'compact') {
    return (
      <div className={className}>
        <p className="text-text-secondary mb-2 text-xs font-semibold">Link do cardápio</p>
        <p className="text-text-primary mb-2 truncate text-sm" title={storeUrl}>
          {displayUrl}
        </p>
        {actions}
      </div>
    );
  }

  return (
    <section
      className={cn('border-border bg-surface rounded-xl border p-4 sm:p-5', className)}
      aria-labelledby="store-share-title"
    >
      <h2 id="store-share-title" className="text-text-primary font-semibold">
        Divulgue seu cardápio
      </h2>
      <p className="text-text-secondary mt-1 text-sm">
        Mande no WhatsApp, coloque no Instagram ou imprima o QR Code.
      </p>
      <p
        className="border-border bg-surface-secondary text-text-primary mt-3 truncate rounded-md border px-3 py-2 font-mono text-sm"
        title={storeUrl}
      >
        {displayUrl}
      </p>
      <div className="mt-3">{actions}</div>
      <a
        className="mt-3 flex min-h-11 items-center justify-center text-sm font-semibold underline underline-offset-4"
        href={
          'https://wa.me/?text=' +
          encodeURIComponent('Conheça o cardápio de ' + storeName + ' ' + storeUrl)
        }
        target="_blank"
        rel="noopener noreferrer"
      >
        Compartilhar no WhatsApp
      </a>
    </section>
  );
}
