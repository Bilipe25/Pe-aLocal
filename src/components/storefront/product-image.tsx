'use client';

import Image from 'next/image';
import { type ReactNode, useState } from 'react';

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
          className="storefront-product-image"
          src={src}
          alt=""
          fill
          sizes={sizes}
          loading={loading}
          fetchPriority={fetchPriority}
          priority={priority}
          onLoad={() => setLoadedSrc(src)}
          onError={() => setFailedSrc(src)}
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
