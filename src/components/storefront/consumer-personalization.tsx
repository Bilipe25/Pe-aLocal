'use client';

import { useEffect, useState, type ComponentProps } from 'react';

import { ConsumerRepurchaseSection } from '@/components/storefront/consumer-repurchase-section';
import { RecentOrdersSection } from '@/components/storefront/recent-orders-section';
import type { PublicRecentOrderDto } from '@/types/storefront';

type PersonalizationPayload =
  | {
      kind: 'shortcuts';
      shortcuts: ComponentProps<typeof ConsumerRepurchaseSection>['shortcuts'];
    }
  | { kind: 'recent'; orders: PublicRecentOrderDto[] }
  | { kind: 'none' };

function isPersonalizationPayload(value: unknown): value is PersonalizationPayload {
  if (!value || typeof value !== 'object') return false;
  const kind = (value as { kind?: unknown }).kind;
  if (kind === 'none') return true;
  if (kind === 'recent') return Array.isArray((value as { orders?: unknown }).orders);
  if (kind === 'shortcuts') {
    const shortcuts = (value as { shortcuts?: { frequent?: unknown } }).shortcuts;
    return Boolean(shortcuts) && Array.isArray(shortcuts?.frequent);
  }
  return false;
}

/**
 * Atalhos de recompra carregados no navegador. A página do catálogo é
 * estática e compartilhada; dados pessoais chegam por uma rota privada.
 */
export function ConsumerPersonalization({
  storeId,
  storeSlug,
}: {
  storeId: string;
  storeSlug: string;
}) {
  const [payload, setPayload] = useState<PersonalizationPayload | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/storefront/${encodeURIComponent(storeSlug)}/personalization`, {
      cache: 'no-store',
      credentials: 'same-origin',
      signal: controller.signal,
    })
      .then((response) => (response.ok ? response.json() : null))
      .then((value: unknown) => {
        if (!controller.signal.aborted && isPersonalizationPayload(value)) setPayload(value);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [storeSlug]);

  if (payload?.kind === 'shortcuts') {
    return (
      <ConsumerRepurchaseSection
        storeId={storeId}
        storeSlug={storeSlug}
        shortcuts={payload.shortcuts}
      />
    );
  }
  if (payload?.kind === 'recent') {
    return <RecentOrdersSection storeId={storeId} storeSlug={storeSlug} orders={payload.orders} />;
  }
  return null;
}
