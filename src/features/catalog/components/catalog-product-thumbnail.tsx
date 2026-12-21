'use client';

import { ImageIcon } from 'lucide-react';
import { useState } from 'react';

import { tenantStoreAssetUrl } from '@/features/assets/urls';
import { cn } from '@/lib/utils';

interface CatalogProductThumbnailProps {
  name: string;
  imageUrl: string | null;
  imageAssetId: string | null;
}

/** Uma falha passageira (rede, banco lento) ganha mais uma tentativa. */
const MAX_ATTEMPTS = 2;

function withAttempt(url: string, attempt: number) {
  if (attempt === 0) return url;
  return `${url}${url.includes('?') ? '&' : '?'}tentativa=${attempt}`;
}

export function CatalogProductThumbnail({
  name,
  imageUrl,
  imageAssetId,
}: CatalogProductThumbnailProps) {
  const resolvedUrl = imageAssetId ? tenantStoreAssetUrl(imageAssetId, 192) : imageUrl;
  // Estado por URL: trocar a foto do produto recomeça do zero.
  const [state, setState] = useState<{ url: string | null; attempt: number; loaded: boolean }>({
    url: resolvedUrl,
    attempt: 0,
    loaded: false,
  });
  const current =
    state.url === resolvedUrl ? state : { url: resolvedUrl, attempt: 0, loaded: false };
  const failed = current.attempt >= MAX_ATTEMPTS;
  const canRenderImage = Boolean(resolvedUrl) && !failed;
  const loading = canRenderImage && !current.loaded;

  function markLoaded() {
    setState({ ...current, loaded: true });
  }
  function retry() {
    const next = { ...current, attempt: current.attempt + 1, loaded: false };
    // A última tentativa espera um pouco: falha passageira costuma passar.
    if (next.attempt < MAX_ATTEMPTS) window.setTimeout(() => setState(next), 1500);
    else setState(next);
  }

  return (
    <span
      className={cn(
        'border-border bg-surface-secondary relative flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-lg border',
        loading && 'animate-pulse',
      )}
      title={canRenderImage ? `Miniatura de ${name}` : `${name} está sem imagem`}
    >
      {/* O ícone de "sem imagem" só aparece quando não há foto (ou ela falhou de vez). */}
      {!canRenderImage ? <ImageIcon className="text-text-muted size-5" aria-hidden="true" /> : null}
      {canRenderImage && resolvedUrl ? (
        // A rota autenticada aceita redimensionamento no edge e evita carregar a imagem original.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={current.attempt}
          src={withAttempt(resolvedUrl, current.attempt)}
          alt=""
          width={56}
          height={56}
          loading="lazy"
          decoding="async"
          className={cn(
            'absolute inset-0 size-full object-cover transition-opacity duration-200',
            current.loaded ? 'opacity-100' : 'opacity-0',
          )}
          // Foto que já carregou (ou falhou) antes da hidratação não dispara os eventos.
          ref={(element) => {
            if (!element?.complete || current.loaded) return;
            if (element.naturalWidth > 0) markLoaded();
            else retry();
          }}
          onLoad={markLoaded}
          onError={retry}
        />
      ) : null}
    </span>
  );
}
