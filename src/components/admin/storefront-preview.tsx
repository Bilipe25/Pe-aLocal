'use client';

import { memo, useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown } from 'lucide-react';

import { CategoryNav } from '@/components/storefront/category-nav';
import { ProductCard } from '@/components/storefront/product-card';
import { StorefrontHero } from '@/components/storefront/storefront-hero';
import { StorefrontSearch } from '@/components/storefront/storefront-search';
import type { AdminStoreAssetItem } from '@/components/admin/store-assets-manager';
import type { AdminStoreCategoryItem } from '@/components/admin/store-category-images-manager';
import { getStorefrontThemeStyle, storefrontThemeClass } from '@/features/customization/theme';
import type { StoreCustomizationConfig } from '@/schemas/customization';

// A prévia mostra a vitrine como o cliente vê.
import '@/app/storefront.css';

type PreviewMode = 'mobile' | 'tablet' | 'desktop';

const PREVIEW_FRAME_HEIGHT = 640;
const PREVIEW_FRAME_DOC = '<!DOCTYPE html><html><head></head><body></body></html>';

function syncFrameStyles(doc: Document) {
  doc.head.querySelectorAll('[data-preview-copied-style]').forEach((node) => node.remove());
  document.head.querySelectorAll('link[rel="stylesheet"], style').forEach((node) => {
    const copy = node.cloneNode(true) as HTMLElement;
    copy.setAttribute('data-preview-copied-style', '');
    doc.head.appendChild(copy);
  });
}

/** Copia fontes, classes e estilos da página para o iframe e acompanha mudanças nos estilos. */
function prepareFrameDocument(iframe: HTMLIFrameElement): MutationObserver | null {
  const doc = iframe.contentDocument;
  if (!doc?.body) return null;
  doc.documentElement.className = document.documentElement.className;
  doc.documentElement.lang = document.documentElement.lang;
  doc.body.className = document.body.className;
  doc.body.style.margin = '0';
  syncFrameStyles(doc);
  const observer = new MutationObserver(() => syncFrameStyles(doc));
  observer.observe(document.head, { childList: true, subtree: true, characterData: true });
  return observer;
}

/**
 * Renderiza a prévia dentro de um iframe com a largura do aparelho: assim as
 * media queries do cardápio valem para a largura da prévia (390px no "Celular"),
 * e não para a janela do painel. Os estilos da página são copiados para o iframe
 * e acompanhados enquanto mudam (recarga de CSS em desenvolvimento).
 */
function PreviewFrame({
  width,
  title,
  children,
  ...dataAttributes
}: {
  width: number;
  title: string;
  children: ReactNode;
  'data-preview-mode': PreviewMode;
  'data-preview-layout': string;
}) {
  const [frame, setFrame] = useState<HTMLIFrameElement | null>(null);
  const [mountNode, setMountNode] = useState<HTMLElement | null>(null);
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const [scale, setScale] = useState(1);

  // Encolhe a moldura para caber na coluna, mantendo a largura real do aparelho por dentro.
  useLayoutEffect(() => {
    if (!container) return;
    const update = () => setScale(Math.min(1, container.clientWidth / width));
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(container);
    return () => observer.disconnect();
  }, [container, width]);

  // Keep the iframe mounted and cancel the previous cue on rapid mode changes.
  useEffect(() => {
    if (
      !container?.animate ||
      !window.matchMedia('(prefers-reduced-motion: no-preference)').matches
    )
      return;
    const cue = container.animate([{ opacity: 0.65 }, { opacity: 1 }], {
      duration: 140,
      easing: 'ease-out',
    });
    return () => cue.cancel();
  }, [container, width]);

  useEffect(() => {
    if (!frame) return;
    let observer: MutationObserver | null = null;

    function handleLoad() {
      if (!frame) return;
      observer?.disconnect();
      observer = prepareFrameDocument(frame);
      const body = frame.contentDocument?.body;
      if (body) setMountNode(body);
    }

    if (frame.contentDocument?.readyState === 'complete' && frame.contentDocument.body) {
      handleLoad();
    }
    frame.addEventListener('load', handleLoad);
    return () => {
      frame.removeEventListener('load', handleLoad);
      observer?.disconnect();
    };
  }, [frame]);

  return (
    <div ref={setContainer} className="w-full min-w-0">
      <div
        className="mx-auto overflow-hidden rounded-md shadow-sm"
        style={{ width: width * scale, height: PREVIEW_FRAME_HEIGHT * scale }}
      >
        <iframe
          ref={setFrame}
          srcDoc={PREVIEW_FRAME_DOC}
          title={title}
          tabIndex={-1}
          className="block border-0 bg-white"
          style={{
            width,
            height: PREVIEW_FRAME_HEIGHT,
            transform: scale < 1 ? `scale(${scale})` : undefined,
            transformOrigin: 'top left',
          }}
          {...dataAttributes}
        />
      </div>
      {mountNode ? createPortal(children, mountNode) : null}
    </div>
  );
}

const PREVIEW_MODES: Record<PreviewMode, { label: string; width: number }> = {
  mobile: { label: 'Celular', width: 390 },
  tablet: { label: 'Tablet', width: 768 },
  desktop: { label: 'Desktop', width: 1080 },
};

const PREVIEW_PRODUCTS = [
  {
    name: 'Especial da casa',
    description: 'Produto em destaque com ingredientes selecionados.',
    basePrice: 2490,
    isFeatured: true,
  },
  {
    name: 'Opção tradicional',
    description: 'Uma apresentação realista para validar o tema.',
    basePrice: 1890,
    isFeatured: false,
  },
] as const;

interface StorefrontPreviewProps {
  config: StoreCustomizationConfig;
  storeName: string;
  storeStatus: 'OPEN' | 'CLOSED' | 'PAUSED';
  logoUrl: string | null;
  coverUrl: string | null;
  categories: AdminStoreCategoryItem[];
  assets: AdminStoreAssetItem[];
  displaySettings?: {
    showEstimatedTimeInHero: boolean;
    showFulfillmentInHero: boolean;
    showMinOrderValueInHero: boolean;
    showOpeningHoursInHero: boolean;
  };
}

export const StorefrontPreview = memo(function StorefrontPreview({
  config,
  storeName,
  storeStatus,
  logoUrl,
  coverUrl,
  categories,
  assets,
  displaySettings,
}: StorefrontPreviewProps) {
  const [mode, setMode] = useState<PreviewMode>('mobile');
  const [mobileOpen, setMobileOpen] = useState(false);
  const [previewSearch, setPreviewSearch] = useState('');
  const previewCategories = useMemo(() => {
    const assetById = new Map(assets.map((asset) => [asset.id, asset]));
    const associationByCategoryId = new Map(
      config.categoryImages.map((association) => [association.categoryId, association.assetId]),
    );
    return categories
      .filter((category) => category.isActive)
      .slice(0, 4)
      .map((category) => {
        const asset = assetById.get(associationByCategoryId.get(category.id) ?? '');
        return {
          id: category.id,
          name: category.name,
          description: category.description,
          imageUrl: asset?.assetType === 'CATEGORY_IMAGE' ? asset.previewUrl : null,
          imageAlt: asset?.assetType === 'CATEGORY_IMAGE' ? asset.altText : null,
        };
      });
  }, [assets, categories, config.categoryImages]);
  const firstCategory = previewCategories[0] ?? null;

  return (
    <section className="border-border bg-surface max-w-full min-w-0 rounded-xl border p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-text-primary font-semibold">Prévia responsiva</h2>
          <p className="text-text-secondary mt-1 text-xs">
            Usa o rascunho em memória, sem publicar.
          </p>
        </div>
        <button
          type="button"
          aria-expanded={mobileOpen}
          aria-controls="storefront-preview-canvas"
          onClick={() => setMobileOpen((current) => !current)}
          className="border-border text-text-secondary inline-flex min-h-11 items-center gap-2 rounded-md border px-3 text-sm xl:hidden"
        >
          {mobileOpen ? 'Fechar prévia' : 'Abrir prévia'}
          <ChevronDown
            className={`h-4 w-4 transition-transform ${mobileOpen ? 'rotate-180' : ''}`}
            aria-hidden="true"
          />
        </button>
        <div
          className={`border-border rounded-lg border p-1 ${mobileOpen ? 'flex' : 'hidden'} xl:flex`}
          role="group"
          aria-label="Tamanho da prévia"
        >
          {(
            Object.entries(PREVIEW_MODES) as [PreviewMode, (typeof PREVIEW_MODES)[PreviewMode]][]
          ).map(([key, item]) => (
            <button
              key={key}
              type="button"
              aria-pressed={mode === key}
              onClick={() => setMode(key)}
              className={`min-h-11 rounded-md px-2 text-xs ${
                mode === key ? 'bg-brand-600 text-white' : 'text-text-secondary'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <div
        id="storefront-preview-canvas"
        className={`border-border bg-surface-secondary mt-4 max-w-full min-w-0 rounded-lg border p-2 [contain:inline-size] ${mobileOpen ? 'block' : 'hidden'} xl:block`}
        role="region"
        tabIndex={0}
        aria-label={`Prévia do cardápio em modo ${PREVIEW_MODES[mode].label.toLowerCase()}`}
      >
        <PreviewFrame
          width={PREVIEW_MODES[mode].width}
          title={`Prévia do cardápio em modo ${PREVIEW_MODES[mode].label.toLowerCase()}`}
          data-preview-mode={mode}
          data-preview-layout={config.theme.layoutTemplate}
        >
          <div
            className={`storefront-theme ${storefrontThemeClass(config)} storefront-button-${config.typography.buttonStyle} storefront-cart-${config.layout.cartPresentation.toLowerCase()} min-h-full`}
            style={getStorefrontThemeStyle(config)}
            aria-hidden="true"
            inert
          >
            <StorefrontHero
              name={storeName}
              description="Cardápio demonstrativo para revisar a personalização."
              availability={{
                acceptingOrders: storeStatus === 'OPEN',
                state:
                  storeStatus === 'OPEN'
                    ? 'OPEN'
                    : storeStatus === 'PAUSED'
                      ? 'PAUSED'
                      : 'MANUALLY_CLOSED',
                reason:
                  storeStatus === 'OPEN'
                    ? 'Aberta agora.'
                    : storeStatus === 'PAUSED'
                      ? 'Os pedidos estão pausados temporariamente.'
                      : 'A loja está fechada manualmente.',
                nextTransitionAt: null,
              }}
              estimatedTime="30–45 min"
              minOrderValue={2000}
              deliveryEnabled
              pickupEnabled
              openingHours={[
                { dayOfWeek: 'MONDAY', openTime: '18:00', closeTime: '23:00' },
                { dayOfWeek: 'FRIDAY', openTime: '18:00', closeTime: '00:00' },
              ]}
              showEstimatedTimeInHero={displaySettings?.showEstimatedTimeInHero ?? true}
              showFulfillmentInHero={displaySettings?.showFulfillmentInHero ?? false}
              showMinOrderValueInHero={displaySettings?.showMinOrderValueInHero ?? true}
              showOpeningHoursInHero={displaySettings?.showOpeningHoursInHero ?? false}
              logoUrl={logoUrl}
              coverUrl={coverUrl}
              config={config}
              storePageHref="#"
            />

            {config.layout.showSearch && (
              <StorefrontSearch
                value={previewSearch}
                onChange={setPreviewSearch}
                onFilterClick={() => undefined}
              />
            )}

            <CategoryNav
              categories={previewCategories}
              activeCategoryId={firstCategory?.id ?? null}
              onCategoryClick={() => undefined}
              variant={config.layout.categoryNavigation}
              showImages={config.layout.showCategoryImages}
            />

            <div className="storefront-catalog">
              <section className="storefront-category-section">
                <div className="storefront-category-heading">
                  {config.layout.showCategoryImages &&
                    config.layout.categoryNavigation === 'DROPDOWN' &&
                    firstCategory?.imageUrl && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={firstCategory.imageUrl}
                        alt={firstCategory.imageAlt ?? firstCategory.name}
                        width={72}
                        height={72}
                        className="storefront-category-heading-image"
                      />
                    )}
                  <h3 className="storefront-section-title">
                    {firstCategory?.name ?? 'Produtos de exemplo'}
                  </h3>
                </div>
                <div
                  className={`storefront-product-grid ${
                    config.layout.productPresentation === 'GRID'
                      ? 'storefront-product-grid-compact'
                      : ''
                  }`}
                >
                  {PREVIEW_PRODUCTS.map((product) => (
                    <ProductCard
                      key={product.name}
                      {...product}
                      imageUrl={null}
                      imageAssetId={null}
                      isSoldOut={false}
                      onClick={() => undefined}
                      showImage={config.layout.showProductImages}
                      showBadges={config.layout.showProductBadges}
                      variant={
                        config.layout.productPresentation === 'GRID' ? 'compact' : 'horizontal'
                      }
                    />
                  ))}
                </div>
              </section>
            </div>

            {config.platformBranding.showPedidoLocalBranding && (
              <footer className="storefront-branding px-4 py-8 text-center text-xs">
                Tecnologia por PedidoLocal
              </footer>
            )}
          </div>
        </PreviewFrame>
      </div>
    </section>
  );
});
