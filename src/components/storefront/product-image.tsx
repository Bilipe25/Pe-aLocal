'use client';

import Image from 'next/image';
import { type ReactNode, useEffect, useRef, useState } from 'react';

/**
 * Falhas passageiras (503 do armazenamento) costumam passar em segundos: tenta
 * de novo antes de trocar a foto pelo monograma. A resposta de erro não fica em
 * cache, então remontar a imagem refaz o pedido.
 */
const RETRY_DELAYS_MS = [1_000, 3_000];

type ProductImageStatus = 'missing' | 'error' | 'loading' | 'loaded';

interface ProductImageProps {
  name: string;
  imageUrl: string | null;
  imageAssetId: string | null;
  sizes: string;
  width: number;
  loading?: 'eager' | 'lazy';
  fetchPriority?: 'high' | 'low' | 'auto';
  priority?: boolean;
  previewImageUrl?: string | null;
  fallback?: ReactNode;
}

export function ProductImage({
  name,
  imageUrl,
  imageAssetId,
  sizes,
  width,
  loading = 'lazy',
  fetchPriority = 'auto',
  priority = false,
  previewImageUrl = null,
  fallback,
}: ProductImageProps) {
  const src = imageAssetId ?? imageUrl;
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const [failedPreviewSrc, setFailedPreviewSrc] = useState<string | null>(null);
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const [retry, setRetry] = useState<{ src: string; attempt: number } | null>(null);
  const retryTimerRef = useRef<number | null>(null);
  const attempt = retry?.src === src ? retry.attempt : 0;

  useEffect(
    () => () => {
      if (retryTimerRef.current !== null) window.clearTimeout(retryTimerRef.current);
    },
    [],
  );

  function handleError(failed: string) {
    const delay = RETRY_DELAYS_MS[attempt];
    if (delay === undefined) {
      setFailedSrc(failed);
      return;
    }
    if (retryTimerRef.current !== null) window.clearTimeout(retryTimerRef.current);
    retryTimerRef.current = window.setTimeout(() => {
      retryTimerRef.current = null;
      setRetry({ src: failed, attempt: attempt + 1 });
    }, delay);
  }
  const hasPreview = Boolean(previewImageUrl && failedPreviewSrc !== previewImageUrl);
  const status: ProductImageStatus = !src
    ? 'missing'
    : failedSrc === src
      ? 'error'
      : loadedSrc === src
        ? 'loaded'
        : 'loading';
  const unavailableLabel =
    !hasPreview && status === 'error' ? `Imagem indisponível para ${name}` : undefined;
  const monogram = name.trim().charAt(0).toLocaleUpperCase('pt-BR') || '•';

  return (
    <div
      className={`storefront-product-image-frame is-${status} ${hasPreview ? 'has-preview' : ''}`}
      aria-label={unavailableLabel}
    >
      {hasPreview && previewImageUrl && (
        <Image
          className="storefront-product-image-preview"
          src={previewImageUrl}
          alt=""
          fill
          sizes={sizes}
          loading="eager"
          loader={() => previewImageUrl}
          onError={() => setFailedPreviewSrc(previewImageUrl)}
          aria-hidden="true"
        />
      )}
      {src && status !== 'error' && (
        <Image
          key={`${src}:${attempt}`}
          className="storefront-product-image"
          src={src}
          alt=""
          fill
          sizes={sizes}
          loading={loading}
          fetchPriority={fetchPriority}
          priority={priority}
          onLoad={() => setLoadedSrc(src)}
          onError={() => handleError(src)}
          data-asset-target-width={width}
        />
      )}
      {status !== 'loaded' && !hasPreview && (
        <span
          className={`storefront-product-image-placeholder ${status === 'loading' ? 'is-loading' : ''}`}
          aria-hidden="true"
        >
          {status === 'loading' ? (
            <span className="storefront-product-image-shimmer" />
          ) : (
            // Sem foto (ou foto que falhou): monograma neutro em vez de ícone de imagem quebrada.
            (fallback ?? <span className="storefront-product-image-monogram">{monogram}</span>)
          )}
        </span>
      )}
    </div>
  );
}
