'use client';

import * as Dialog from '@radix-ui/react-dialog';
import { MessageCircle, PartyPopper } from 'lucide-react';
import { useMemo } from 'react';

import { Button } from '@/components/ui/button';
import { StoreShareCard } from '@/features/stores/components/store-share-card';
import { qrSvg } from '@/lib/qr/qr-download';

const STORAGE_PREFIX = 'pedidolocal:store-live-celebrated:';

function storageKey(storeId: string) {
  return `${STORAGE_PREFIX}${storeId}`;
}

/** A comemoração aparece uma vez por loja neste aparelho. */
export function wasStoreLiveCelebrated(storeId: string) {
  try {
    return window.localStorage.getItem(storageKey(storeId)) === '1';
  } catch {
    return true;
  }
}

export function markStoreLiveCelebrated(storeId: string) {
  try {
    window.localStorage.setItem(storageKey(storeId), '1');
  } catch {
    // Sem armazenamento (aba anônima restrita): só não lembra para a próxima vez.
  }
}

/** Mensagem pronta para o lojista mandar aos clientes pelo WhatsApp. */
export function storeLiveWhatsappHref(storeName: string, storeUrl: string) {
  const text = `Agora a ${storeName} recebe pedidos pelo nosso cardápio digital! Peça por aqui: ${storeUrl}`;
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

export function StoreLiveCelebration({
  open,
  onOpenChange,
  storeName,
  storeUrl,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  storeName: string;
  storeUrl: string;
}) {
  const svg = useMemo(() => qrSvg(storeUrl), [storeUrl]);
  const displayUrl = storeUrl.replace(/^https?:\/\//, '');

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="bg-tinta/60 fixed inset-0 z-[60]" />
        <Dialog.Content className="first-order-content bg-surface fixed inset-x-0 bottom-0 z-[60] max-h-[92dvh] overflow-y-auto rounded-t-2xl p-5 shadow-xl focus:outline-none sm:top-1/2 sm:bottom-auto sm:left-1/2 sm:w-[min(92vw,26rem)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl sm:p-6">
          <div className="text-center">
            <span className="first-order-icon bg-success-light text-success mx-auto inline-flex h-14 w-14 items-center justify-center rounded-full">
              <PartyPopper className="h-7 w-7" aria-hidden="true" />
            </span>
            <Dialog.Title className="font-display text-text-primary mt-4 text-2xl font-bold">
              Sua loja está no ar! 🎉
            </Dialog.Title>
            <Dialog.Description className="text-text-secondary mt-2 text-sm">
              Agora é divulgar: mande o link para seus clientes e deixe o QR Code no balcão e nas
              embalagens.
            </Dialog.Description>
          </div>
          <div
            className="mx-auto mt-4 aspect-square w-40 rounded-lg bg-white p-2 [&_svg]:h-full [&_svg]:w-full"
            role="img"
            aria-label={`QR Code que abre ${displayUrl}`}
            dangerouslySetInnerHTML={{ __html: svg }}
          />
          <p className="text-text-primary mt-2 text-center text-sm font-semibold break-all">
            {displayUrl}
          </p>
          <Button asChild className="mt-4 w-full">
            <a href={storeLiveWhatsappHref(storeName, storeUrl)} target="_blank" rel="noreferrer">
              <MessageCircle aria-hidden="true" /> Mandar para meus clientes no WhatsApp
            </a>
          </Button>
          <StoreShareCard
            variant="compact"
            className="mt-3"
            storeName={storeName}
            storeUrl={storeUrl}
          />
          <Dialog.Close asChild>
            <Button type="button" variant="ghost" className="mt-2 w-full">
              Agora não
            </Button>
          </Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
