'use client';
import { recordBannerTap } from './banner-events';

import { Clock, SearchX } from 'lucide-react';
import {
  Fragment,
  type ReactNode,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import Image from 'next/image';

import { toast } from 'sonner';
import { CartFab } from '@/components/storefront/cart-fab';
import { CategoryNav } from '@/components/storefront/category-nav';
import {
  STOREFRONT_PRODUCT_DETAIL_CACHE_MAX_ENTRIES,
  STOREFRONT_PRODUCT_DETAIL_CACHE_TTL_MS,
  useOptionalStorefrontClientState,
} from '@/components/storefront/storefront-client-state-provider';
import { ProductCard } from '@/components/storefront/product-card';
import { ProductModal } from '@/components/storefront/product-modal';
import { readCartWindowScroll } from '@/lib/navigation/cart-window';
import { useStorefrontCanSchedule } from '@/components/storefront/storefront-scheduling-context';
import { ScrollToTop } from '@/components/storefront/scroll-to-top';
import { StoreBanners } from '@/components/storefront/store-banners';
import { StorefrontFilters } from '@/components/storefront/storefront-filters';
import { StorefrontBenefits } from '@/components/storefront/storefront-benefits';
import { StorefrontOffers } from '@/components/storefront/storefront-offers';
import { MenuBanners } from './menu-banners';
import type { BannerBatch, MenuCard } from '@/domain/banners/menu-batch';
import { useLiveCatalog } from '@/hooks/use-live-offers';
import { buildStorefrontBenefits } from '@/features/storefront/benefits';
import { productPromotionPrices } from '@/features/storefront/offer-presentation';
import { StorefrontSearch } from '@/components/storefront/storefront-search';
import { storeAssetUrl } from '@/features/assets/urls';
import {
  createCatalogIndex,
  filterIndexedCatalog,
  type CatalogSort,
} from '@/features/storefront/catalog-filter';
import {
  allowsPassiveProductDetailPrefetch,
  createFullscreenProductImageWarmer,
  ProductDetailPrefetchQueue,
} from '@/features/storefront/product-detail-prefetch';
import { STOCK_CHANGED_EVENT } from '@/hooks/use-stock-refresh';
import { reportStorefrontEvent } from '@/lib/checkout/telemetry';
import { formatCurrency } from '@/lib/utils';
import type { StoreCustomizationConfig, StoreSection } from '@/schemas/customization';
import {
  type CartItem,
  selectCartStoreId,
  selectCartTotal,
  useCartStore,
} from '@/stores/cart-store';
import type {
  PublicLoyaltyPromiseDto,
  PublicStorefrontBannerDto,
  PublicStorefrontCategoryDto,
  PublicStorefrontProductDetailDto,
  PublicStorefrontProductDetailResponseDto,
  PublicStorefrontProductSummaryDto,
  PublicStorefrontOfferDto,
} from '@/types/storefront';
import { useFavoritesStore } from '@/stores/favorites-store';

interface CatalogViewProps {
  categories: PublicStorefrontCategoryDto[];
  offers?: PublicStorefrontOfferDto[];
  storeId: string;
  storeSlug: string;
  /** `null` enquanto o horário ainda é avaliado no navegador (vitrine estática). */
  storeOpen: boolean | null;
  customization: StoreCustomizationConfig;
  banners: PublicStorefrontBannerDto[];
  initialMenu?: BannerBatch;
  couponFulfillment?:
    import('@/features/storefront/cart-fulfillment').CartFulfillmentOptions | null;
  couponScheduledFor?: string | null;
  initialCouponCode?: string | null;
  showFeaturedProductsSection?: boolean;
  minOrderValue?: number | null;
  /** Fidelidade ativa, anunciada na faixa de benefícios; ausente no consumo no local. */
  loyalty?: PublicLoyaltyPromiseDto | null;
  personalizationSlot?: ReactNode;
  /** Aviso abaixo das categorias quando a loja não recebe pedidos. */
  closedNotice?: string | null;
  cartScopeId?: string;
  /** Só na mesa: página da sacola aberta pela barra flutuante. */
  cartHref?: string;
}

type ProductDetailState =
  | { productId: string; status: 'loading' }
  | { productId: string; status: 'success'; detail: PublicStorefrontProductDetailDto }
  | { productId: string; status: 'error'; message: string };

type LocalProductDetailCache = Map<
  string,
  { detail: PublicStorefrontProductDetailDto; expiresAt: number }
>;

function readLocalProductDetail(cache: LocalProductDetailCache, productId: string) {
  const cached = cache.get(productId);
  if (!cached) return null;
  if (cached.expiresAt > Date.now()) {
    cache.delete(productId);
    cache.set(productId, cached);
    return cached.detail;
  }
  cache.delete(productId);
  return null;
}

function writeLocalProductDetail(
  cache: LocalProductDetailCache,
  productId: string,
  detail: PublicStorefrontProductDetailDto,
) {
  const now = Date.now();
  for (const [cachedProductId, cached] of cache) {
    if (cached.expiresAt <= now) cache.delete(cachedProductId);
  }
  cache.delete(productId);
  while (cache.size >= STOREFRONT_PRODUCT_DETAIL_CACHE_MAX_ENTRIES) {
    const leastRecentlyUsedProductId = cache.keys().next().value;
    if (typeof leastRecentlyUsedProductId !== 'string') break;
    cache.delete(leastRecentlyUsedProductId);
  }
  cache.set(productId, {
    detail,
    expiresAt: now + STOREFRONT_PRODUCT_DETAIL_CACHE_TTL_MS,
  });
}

function isProductDetailResponse(
  value: unknown,
  productId: string,
): value is PublicStorefrontProductDetailResponseDto {
  if (!value || typeof value !== 'object' || !('product' in value)) return false;
  const product = value.product;
  if (!product || typeof product !== 'object') return false;
  return (
    'id' in product &&
    product.id === productId &&
    'optionGroups' in product &&
    Array.isArray(product.optionGroups)
  );
}

function getProductDetailErrorMessage(payload: unknown, status: number) {
  if (status === 404) return 'Este produto não está mais disponível.';
  if (
    payload &&
    typeof payload === 'object' &&
    'message' in payload &&
    typeof payload.message === 'string'
  ) {
    return payload.message;
  }
  return 'Não foi possível carregar os detalhes. Tente novamente.';
}

const MIN_FEATURED_SECTION_PRODUCTS = 2;
const NO_CART_ITEMS: CartItem[] = [];

export function CatalogView({
  categories: initialCategories,
  offers: initialOffers,
  storeId,
  storeSlug,
  storeOpen,
  customization,
  banners,
  initialMenu,
  couponFulfillment,
  couponScheduledFor,
  initialCouponCode,
  showFeaturedProductsSection = true,
  minOrderValue,
  personalizationSlot,
  closedNotice = null,
  cartScopeId = storeId,
  cartHref,
  loyalty = null,
}: CatalogViewProps) {
  const {
    offers,
    menu,
    recheck,
    categories: updatedCategories,
  } = useLiveCatalog(
    storeSlug,
    initialOffers,
    cartHref?.startsWith('/q/') ? 'DINE_IN' : undefined,
    initialMenu,
  );
  const categories = updatedCategories ?? initialCategories;
  const shellState = useOptionalStorefrontClientState();
  const shellManagesStore = shellState?.storeId === storeId && shellState.storeSlug === storeSlug;
  const shellManagesCart = shellManagesStore && cartScopeId === storeId;
  const getCatalogMemory = shellState?.getCatalogMemory;
  const updateCatalogMemory = shellState?.updateCatalogMemory;
  const getCachedProductDetail = shellState?.getCachedProductDetail;
  const cacheProductDetail = shellState?.cacheProductDetail;
  const requestSharedProductDetail = shellState?.requestProductDetail;
  const setStore = useCartStore((state) => state.setStore);
  const setCouponCode = useCartStore((state) => state.setCouponCode);
  const cartStoreId = useCartStore(selectCartStoreId);
  const cartTotal = useCartStore(selectCartTotal);
  const addCartItem = useCartStore((state) => state.addItem);
  const removeCartQuantity = useCartStore((state) => state.removeQuantity);

  const cartItems = useCartStore((state) =>
    state.storeId === cartScopeId ? state.items : NO_CART_ITEMS,
  );
  const cartQuantities = useMemo(() => {
    const quantities = new Map<string, number>();
    for (const item of cartItems) {
      if (item.kind === 'COMBO') continue;
      quantities.set(item.productId, (quantities.get(item.productId) ?? 0) + item.quantity);
    }
    return quantities;
  }, [cartItems]);
  /** Sem o aviso na tela, quem usa leitor de tela ouve a mudança por aqui. */
  const [cartAnnouncement, setCartAnnouncement] = useState('');
  const canSchedule = useStorefrontCanSchedule();
  const quickAddEnabled = storeOpen === true || (storeOpen === false && canSchedule);
  const setFavoriteStore = useFavoritesStore((state) => state.setStore);
  const favoriteProductIds = useFavoritesStore((state) => state.productIds);
  const toggleFavorite = useFavoritesStore((state) => state.toggleFavorite);
  const [activeCategoryId, setActiveCategoryId] = useState<string | null>(() => {
    const remembered = getCatalogMemory?.().activeCategoryId;
    return remembered && categories.some((category) => category.id === remembered)
      ? remembered
      : (categories[0]?.id ?? null);
  });
  const productWindow = useRef<ProductWindowHandle>(null);
  const [search, setSearch] = useState(() => getCatalogMemory?.().search ?? '');
  const [sort, setSort] = useState<CatalogSort>(() => getCatalogMemory?.().sort ?? 'RELEVANCE');
  const [onlyAvailable, setOnlyAvailable] = useState(
    () => getCatalogMemory?.().onlyAvailable ?? false,
  );
  const [filtersOpen, setFiltersOpen] = useState(false);
  const deferredSearch = useDeferredValue(search);
  const lastFocusedProductRef = useRef<HTMLElement | null>(null);
  const featuredSectionRef = useRef<HTMLElement | null>(null);
  const featuredViewedKeyRef = useRef<string | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [searchOutOfView, setSearchOutOfView] = useState(false);
  const catalogRef = useRef<HTMLElement>(null);
  const selectedProductIdRef = useRef<string | null>(null);
  const scrollYRef = useRef(getCatalogMemory?.().scrollY ?? 0);
  const productDetailCacheRef = useRef<LocalProductDetailCache>(new Map());
  const localProductDetailRequestsRef = useRef(
    new Map<string, Promise<PublicStorefrontProductDetailDto>>(),
  );
  const productDetailPrefetchQueueRef = useRef<ProductDetailPrefetchQueue | null>(null);

  useEffect(() => {
    if (!shellManagesCart) setStore(cartScopeId, storeSlug);
    if (initialCouponCode) setCouponCode(initialCouponCode);
  }, [cartScopeId, initialCouponCode, setCouponCode, setStore, shellManagesCart, storeSlug]);
  const availableProductIds = useMemo(
    () => categories.flatMap((category) => category.products.map((product) => product.id)),
    [categories],
  );
  useEffect(() => {
    if (shellManagesStore) return;
    setFavoriteStore(storeId, availableProductIds);
  }, [availableProductIds, setFavoriteStore, shellManagesStore, storeId]);

  useEffect(() => {
    if (!shellManagesStore) return;
    updateCatalogMemory?.({ search, sort, onlyAvailable, activeCategoryId });
  }, [activeCategoryId, onlyAvailable, search, shellManagesStore, sort, updateCatalogMemory]);

  useEffect(() => {
    if (!shellManagesStore) return;

    // Na volta do checkout a memória das abas já se foi; vale o ponto guardado ao abrir a sacola.
    const rememberedScrollY = getCatalogMemory?.().scrollY || readCartWindowScroll();
    let secondFrame = 0;
    const firstFrame = requestAnimationFrame(() => {
      secondFrame = requestAnimationFrame(() => {
        window.scrollTo({ top: rememberedScrollY, behavior: 'auto' });
        scrollYRef.current = rememberedScrollY;
      });
    });
    // A posição é anotada durante a rolagem, com o cardápio na tela. Ler
    // window.scrollY só na saída gravava a posição da próxima página (a sacola
    // já rolada para o topo), e a volta ao cardápio caía no começo da lista.
    const rememberScroll = () => {
      if (!catalogRef.current?.isConnected) return;
      scrollYRef.current = window.scrollY;
    };
    window.addEventListener('scroll', rememberScroll, { passive: true });

    return () => {
      cancelAnimationFrame(firstFrame);
      cancelAnimationFrame(secondFrame);
      window.removeEventListener('scroll', rememberScroll);
      updateCatalogMemory?.({ scrollY: scrollYRef.current });
    };
  }, [getCatalogMemory, shellManagesStore, updateCatalogMemory]);

  const promotionalPrices = useMemo(() => productPromotionPrices(offers), [offers]);
  const benefits = useMemo(() => buildStorefrontBenefits({ offers, loyalty }), [offers, loyalty]);
  const catalogIndex = useMemo(
    () => createCatalogIndex(categories, promotionalPrices),
    [categories, promotionalPrices],
  );
  const productsById = useMemo(
    () =>
      new Map(
        categories.flatMap((category) =>
          category.products.map((product) => [product.id, product] as const),
        ),
      ),
    [categories],
  );
  const visibleCategories = useMemo(() => {
    return filterIndexedCatalog(catalogIndex, {
      query: deferredSearch,
      sort,
      onlyAvailable,
    });
  }, [catalogIndex, deferredSearch, onlyAvailable, sort]);

  // A vitrine só vale com 2+ destaques disponíveis: com um só, ela repete o
  // produto que já abre a categoria (destaque vem primeiro) e no computador
  // vira um card solitário numa faixa vazia. O selo "Destaque" fica no card.
  const featuredProducts = useMemo(() => {
    const products = visibleCategories
      .flatMap((category) => category.products)
      .filter((product) => product.isFeatured && !product.isSoldOut);
    return products.length >= MIN_FEATURED_SECTION_PRODUCTS ? products : [];
  }, [visibleCategories]);
  const visibleProductCount = useMemo(
    () => visibleCategories.reduce((count, category) => count + category.products.length, 0),
    [visibleCategories],
  );
  const favoriteProductIdSet = useMemo(() => new Set(favoriteProductIds), [favoriteProductIds]);
  const cartTotalForStore = useMemo(
    () => (cartStoreId === cartScopeId ? cartTotal : 0),
    [cartScopeId, cartStoreId, cartTotal],
  );
  const effectiveMinOrder = minOrderValue ?? 0;
  const missingForMinimum = useMemo(() => {
    if (effectiveMinOrder <= 0 || cartTotalForStore <= 0) return 0;
    return Math.max(0, effectiveMinOrder - cartTotalForStore);
  }, [effectiveMinOrder, cartTotalForStore]);
  // Ocultar "Menu de categorias" na ordem das seções esconde o menu em qualquer formato.
  const showCategoryNavigation = customization.layout.sectionOrder.includes('CATEGORIES');
  const stickyCategoryNavigation =
    showCategoryNavigation && customization.layout.categoryNavigation === 'HORIZONTAL_STICKY';
  // "Lista vertical": barra lateral fixa ao lado do catálogo no computador; no celular
  // vira uma barra horizontal fixa sobre o catálogo (ver .storefront-catalog-layout).
  const sidebarCategoryNavigation =
    showCategoryNavigation && customization.layout.categoryNavigation === 'VERTICAL';
  const featuredSectionEnabled =
    customization.layout.showFeaturedProducts && showFeaturedProductsSection;
  const resolvedActiveCategoryId = visibleCategories.some(
    (category) => category.id === activeCategoryId,
  )
    ? activeCategoryId
    : (visibleCategories[0]?.id ?? null);
  const activeFilterCount = Number(sort !== 'RELEVANCE') + Number(onlyAvailable);

  // Durante a busca, um chip sozinho não ajuda a navegar: a barra some.
  const hideLoneSearchCategory = Boolean(deferredSearch.trim()) && visibleCategories.length <= 1;
  const categoryNavigation = visibleCategories.length > 0 && !hideLoneSearchCategory && (
    <CategoryNav
      categories={visibleCategories.map((category) => ({
        id: category.id,
        name: category.name,
        imageAssetId: category.image?.id ?? null,
        imageUrl: category.image ? storeAssetUrl(category.image.id, 96) : null,
        imageAlt: category.image?.altText ?? null,
      }))}
      activeCategoryId={resolvedActiveCategoryId}
      onCategoryClick={handleCategoryClick}
      variant={customization.layout.categoryNavigation}
      showImages={customization.layout.showCategoryImages}
      onSearchClick={
        customization.layout.showSearch && stickyCategoryNavigation && searchOutOfView
          ? focusSearchField
          : undefined
      }
    />
  );

  function focusSearchField() {
    const input = searchInputRef.current;
    if (!input) return;
    // O foco precisa acontecer no toque para o teclado abrir no iPhone.
    input.focus({ preventScroll: true });
    const shell = input.closest('.storefront-search-shell');
    if (!shell) return;
    window.scrollTo({
      top: window.scrollY + shell.getBoundingClientRect().top - 8,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    });
  }

  function jumpToCategoryFromEmptySearch(id: string) {
    setSearch('');
    // Espera a lista completa voltar antes de rolar até a categoria.
    window.setTimeout(() => handleCategoryClick(id), 80);
  }

  function scrollToOffers() {
    const reduceMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    document.getElementById('ofertas')?.scrollIntoView({
      behavior: reduceMotion ? 'auto' : 'smooth',
      block: 'start',
    });
  }

  function handleCategoryClick(id: string) {
    if (!id) return;
    setActiveCategoryId(id);
    document.getElementById(`category-${id}`)?.scrollIntoView({
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      block: 'start',
    });
  }

  const fetchProductDetail = useCallback(
    async (product: PublicStorefrontProductSummaryDto) => {
      const response = await fetch(
        `/api/storefront/${encodeURIComponent(storeSlug)}/products/${encodeURIComponent(product.id)}`,
        { headers: { Accept: 'application/json' } },
      );
      const payload: unknown = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(getProductDetailErrorMessage(payload, response.status));
      }
      if (!isProductDetailResponse(payload, product.id)) {
        throw new Error('Os detalhes recebidos são inválidos. Tente novamente.');
      }
      return payload.product;
    },
    [storeSlug],
  );

  const resolveProductDetail = useCallback(
    (product: PublicStorefrontProductSummaryDto, bypassCache = false) => {
      if (shellManagesStore && requestSharedProductDetail) {
        return requestSharedProductDetail(product.id, () => fetchProductDetail(product), {
          bypassCache,
        });
      }

      if (!bypassCache) {
        const cached = readLocalProductDetail(productDetailCacheRef.current, product.id);
        if (cached) return Promise.resolve(cached);
      }
      const inFlight = localProductDetailRequestsRef.current.get(product.id);
      if (inFlight) return inFlight;

      const request = fetchProductDetail(product)
        .then((detail) => {
          writeLocalProductDetail(productDetailCacheRef.current, product.id, detail);
          if (shellManagesStore) cacheProductDetail?.(product.id, detail);
          return detail;
        })
        .finally(() => {
          if (localProductDetailRequestsRef.current.get(product.id) === request) {
            localProductDetailRequestsRef.current.delete(product.id);
          }
        });
      localProductDetailRequestsRef.current.set(product.id, request);
      return request;
    },
    [cacheProductDetail, fetchProductDetail, requestSharedProductDetail, shellManagesStore],
  );

  const loadProductDetail = useCallback(
    async (product: PublicStorefrontProductSummaryDto, bypassCache = false) => {
      const cachedDetail = shellManagesStore
        ? getCachedProductDetail?.(product.id)
        : readLocalProductDetail(productDetailCacheRef.current, product.id);
      if (!bypassCache && cachedDetail) {
        productWindow.current?.update({
          productId: product.id,
          status: 'success',
          detail: cachedDetail,
        });
        return;
      }

      productWindow.current?.update({ productId: product.id, status: 'loading' });

      try {
        const detail = await resolveProductDetail(product, bypassCache);
        if (selectedProductIdRef.current === product.id) {
          productWindow.current?.update({
            productId: product.id,
            status: 'success',
            detail,
          });
        }
      } catch (error) {
        if (selectedProductIdRef.current !== product.id) return;
        productWindow.current?.update({
          productId: product.id,
          status: 'error',
          message:
            error instanceof Error
              ? error.message
              : 'Não foi possível carregar os detalhes. Tente novamente.',
        });
      }
    },
    [getCachedProductDetail, resolveProductDetail, shellManagesStore],
  );

  const warmFullscreenProductImage = useMemo(() => createFullscreenProductImageWarmer(), []);
  const prefetchProductDetail = useCallback(
    (product: PublicStorefrontProductSummaryDto, priority: 'viewport' | 'intent') => {
      if (!allowsPassiveProductDetailPrefetch()) return;
      productDetailPrefetchQueueRef.current?.enqueue(product, priority);
    },
    [],
  );

  useEffect(() => {
    const queue = new ProductDetailPrefetchQueue(
      (product) => resolveProductDetail(product),
      warmFullscreenProductImage,
    );
    productDetailPrefetchQueueRef.current = queue;
    return () => {
      if (productDetailPrefetchQueueRef.current === queue) {
        productDetailPrefetchQueueRef.current = null;
      }
      queue.dispose();
    };
  }, [resolveProductDetail, warmFullscreenProductImage]);

  function openProduct(product: PublicStorefrontProductSummaryDto, promotionalPrice?: number) {
    lastFocusedProductRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    selectedProductIdRef.current = product.id;
    productWindow.current?.open(
      product,
      promotionalPrice ?? promotionalPrices.get(product.id) ?? null,
    );
    productDetailPrefetchQueueRef.current?.prioritizeExplicitRequest(product.id);
    void loadProductDetail(product, !!updatedCategories);
  }

  function productCartLines(productId: string) {
    return useCartStore
      .getState()
      .items.filter((item) => item.kind !== 'COMBO' && item.productId === productId);
  }

  function announceCartQuantity(product: Pick<PublicStorefrontProductSummaryDto, 'id' | 'name'>) {
    const quantity = productCartLines(product.id).reduce((sum, item) => sum + item.quantity, 0);
    setCartAnnouncement(
      quantity === 0
        ? `${product.name} saiu da sacola.`
        : `${quantity} ${quantity === 1 ? 'unidade' : 'unidades'} de ${product.name} na sacola.`,
    );
  }

  /** Tira primeiro da linha sem observação; a que tem recado do cliente fica por último. */
  function quickRemoveProduct(product: PublicStorefrontProductSummaryDto) {
    const lines = productCartLines(product.id);
    const line = lines.find((item) => !item.notes) ?? lines.at(-1);
    if (!line) return;
    removeCartQuantity(line.id, 1);
    announceCartQuantity(product);
  }

  /** Produto sem opções: um toque no "+" já põe na sacola, como o cliente espera. */
  function quickAddProduct(product: PublicStorefrontProductSummaryDto) {
    const promotionalPrice = promotionalPrices.get(product.id);
    const result = addCartItem({
      productId: product.id,
      productName: product.name,
      basePrice: product.basePrice,
      quantity: 1,
      notes: '',
      selectedOptions: [],
      unitPrice: promotionalPrice ?? product.basePrice,
      imageUrl: product.imageUrl,
      imageAssetId: product.imageAssetId,
      imageAlt: product.name,
    });
    if (result.quantityAdded === 0) {
      toast.error('Limite de 99 unidades atingido', {
        description: 'Reduza a quantidade na sacola antes de adicionar mais deste item.',
      });
      return;
    }
    announceCartQuantity(product);
  }

  function closeProduct() {
    selectedProductIdRef.current = null;
    productWindow.current?.close();
    requestAnimationFrame(() => lastFocusedProductRef.current?.focus());
  }

  useEffect(
    () => () => {
      selectedProductIdRef.current = null;
      productDetailCacheRef.current.clear();
      localProductDetailRequestsRef.current.clear();
    },
    [],
  );

  // Um adicional acabou ou voltou: as opções guardadas não valem mais.
  useEffect(() => {
    const forget = () => {
      productDetailCacheRef.current.clear();
      localProductDetailRequestsRef.current.clear();
    };
    window.addEventListener(STOCK_CHANGED_EVENT, forget);
    return () => window.removeEventListener(STOCK_CHANGED_EVENT, forget);
  }, []);

  useEffect(() => {
    if (!featuredSectionEnabled || featuredProducts.length === 0) return;
    const viewedKey = featuredProducts.map((product) => product.id).join(',');
    if (featuredViewedKeyRef.current === viewedKey) return;
    const section = featuredSectionRef.current;
    if (!section || typeof IntersectionObserver === 'undefined') {
      featuredViewedKeyRef.current = viewedKey;
      reportStorefrontEvent(storeSlug, { event: 'featured_section_viewed' });
      return;
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting || featuredViewedKeyRef.current === viewedKey) return;
        featuredViewedKeyRef.current = viewedKey;
        reportStorefrontEvent(storeSlug, { event: 'featured_section_viewed' });
        observer.disconnect();
      },
      { threshold: 0.25 },
    );
    observer.observe(section);
    return () => observer.disconnect();
  }, [featuredProducts, featuredSectionEnabled, storeSlug]);

  useEffect(() => {
    if (!customization.layout.showSearch) return;
    const shell = searchInputRef.current?.closest('.storefront-search-shell');
    if (!shell || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(([entry]) => {
      setSearchOutOfView(Boolean(entry && !entry.isIntersecting));
    });
    observer.observe(shell);
    return () => observer.disconnect();
  }, [customization.layout.showSearch]);

  function clearSearch() {
    setSearch('');
    requestAnimationFrame(() => searchInputRef.current?.focus());
  }

  function clearCatalogFilters() {
    setSearch('');
    setSort('RELEVANCE');
    setOnlyAvailable(false);
    requestAnimationFrame(() => searchInputRef.current?.focus());
  }

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            const id = entry.target.getAttribute('data-category-id');
            if (id) setActiveCategoryId(id);
          }
        }
      },
      { rootMargin: '-100px 0px -60% 0px', threshold: 0 },
    );

    const sections = catalogRef.current?.querySelectorAll('[data-category-id]') ?? [];
    sections.forEach((section) => observer.observe(section));
    return () => observer.disconnect();
  }, [visibleCategories]);

  useEffect(() => {
    if (!allowsPassiveProductDetailPrefetch() || typeof IntersectionObserver === 'undefined') {
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const productId = entry.target.getAttribute('data-product-prefetch-id');
          const product = productId ? productsById.get(productId) : undefined;
          if (product && productDetailPrefetchQueueRef.current?.enqueue(product, 'viewport')) {
            observer.unobserve(entry.target);
          }
        }
      },
      { rootMargin: '360px 0px', threshold: 0.01 },
    );
    const cards = [featuredSectionRef.current, catalogRef.current].flatMap((container) =>
      container
        ? Array.from(container.querySelectorAll<HTMLElement>('[data-product-prefetch-id]'))
        : [],
    );
    cards.forEach((card) => observer.observe(card));
    return () => observer.disconnect();
  }, [productsById, visibleCategories]);

  const productCard = (
    product: PublicStorefrontProductSummaryDto,
    variant: 'featured' | 'horizontal' | 'compact',
    withAnchor = false,
    featuredPosition?: number,
  ) => (
    <ProductCard
      key={product.id}
      id={withAnchor ? `product-${product.id}` : undefined}
      name={product.name}
      description={product.description}
      basePrice={product.basePrice}
      startingPrice={product.startingPrice}
      promotionalPrice={promotionalPrices.get(product.id)}
      isFeatured={product.isFeatured}
      highlight={product.highlight}
      isSoldOut={product.isSoldOut}
      tags={product.tags}
      servesPeople={product.servesPeople}
      imageUrl={product.imageUrl}
      imageAssetId={product.imageAssetId}
      prefetchId={product.id}
      onPrefetchIntent={() => prefetchProductDetail(product, 'intent')}
      onClick={() => {
        if (featuredPosition !== undefined) {
          reportStorefrontEvent(storeSlug, {
            event: 'featured_product_clicked',
            productId: product.id,
            position: featuredPosition,
          });
        }
        openProduct(product);
      }}
      onQuickAdd={
        quickAddEnabled && product.requiresConfiguration === false && !product.isSoldOut
          ? () => quickAddProduct(product)
          : undefined
      }
      showImage={customization.layout.showProductImages}
      showBadges={customization.layout.showProductBadges}
      variant={variant}
      isFavorite={favoriteProductIdSet.has(product.id)}
      onFavoriteToggle={() => toggleFavorite(product.id)}
      cart={{
        quantity: cartQuantities.get(product.id) ?? 0,
        closed: storeOpen === false && !canSchedule,
        onRemove:
          product.requiresConfiguration === false ? () => quickRemoveProduct(product) : undefined,
      }}
    />
  );

  function renderSection(section: StoreSection) {
    if (section === 'CATEGORIES' && visibleCategories.length > 0) {
      if (stickyCategoryNavigation || sidebarCategoryNavigation) return null;
      // Sem contêiner extra: o menu de seleção continua fixo no topo ao rolar.
      return <Fragment key={section}>{categoryNavigation}</Fragment>;
    }

    if (section === 'BANNERS') {
      if (initialMenu) return null;
      return <StoreBanners key={section} banners={banners} />;
    }

    if (section === 'FEATURED' && featuredSectionEnabled && featuredProducts.length > 0) {
      return (
        <section
          key={section}
          ref={featuredSectionRef}
          className="storefront-featured-section"
          aria-labelledby="featured-products-title"
        >
          <h2 id="featured-products-title" className="storefront-section-title">
            Destaques
          </h2>
          <div className="storefront-featured-track" aria-label="Produtos em destaque">
            {featuredProducts.map((product, position) =>
              productCard(product, 'featured', false, position),
            )}
          </div>
        </section>
      );
    }

    if (section === 'CATALOG') {
      const catalog = (
        <main
          ref={catalogRef}
          className="storefront-catalog storefront-content-arrival"
          aria-busy={search !== deferredSearch}
        >
          {visibleCategories.length === 0 ? (
            <section className="storefront-empty">
              <div className="storefront-empty-icon" aria-hidden="true">
                <SearchX aria-hidden="true" />
              </div>
              <h2 className="storefront-empty-title">
                {deferredSearch.trim()
                  ? `Nenhum resultado para “${deferredSearch.trim()}”`
                  : activeFilterCount > 0
                    ? 'Nenhum produto com esses filtros'
                    : 'Cardápio em atualização'}
              </h2>
              <p>
                {deferredSearch.trim()
                  ? 'Tente outro nome ou limpe a busca para navegar pelas categorias.'
                  : activeFilterCount > 0
                    ? 'Remova os filtros para voltar a ver todos os itens do cardápio.'
                    : 'A loja ainda não publicou produtos disponíveis. Volte em breve.'}
              </p>
              {(deferredSearch.trim() || activeFilterCount > 0) && (
                <button
                  type="button"
                  onClick={activeFilterCount > 0 ? clearCatalogFilters : clearSearch}
                  className="storefront-empty-action"
                >
                  {activeFilterCount > 0 ? 'Limpar busca e filtros' : 'Limpar busca'}
                </button>
              )}
              {deferredSearch.trim() &&
                activeFilterCount === 0 &&
                categories.some((category) => category.products.length > 0) && (
                  <div className="storefront-empty-suggestions">
                    <p>Ou veja uma categoria:</p>
                    <div>
                      {categories
                        .filter((category) => category.products.length > 0)
                        .map((category) => (
                          <button
                            type="button"
                            key={category.id}
                            onClick={() => jumpToCategoryFromEmptySearch(category.id)}
                          >
                            {category.name}
                          </button>
                        ))}
                    </div>
                  </div>
                )}
            </section>
          ) : (
            visibleCategories.map((category) => (
              <section
                key={category.id}
                id={`category-${category.id}`}
                data-category-id={category.id}
                className="storefront-category-section storefront-section-reveal"
              >
                <div className="storefront-category-heading">
                  {customization.layout.showCategoryImages &&
                    customization.layout.categoryNavigation === 'DROPDOWN' &&
                    category.image && (
                      <Image
                        src={category.image.id}
                        width={96}
                        height={96}
                        sizes="72px"
                        alt={category.image.altText}
                        loading="lazy"
                        onError={(event) => {
                          event.currentTarget.style.visibility = 'hidden';
                        }}
                        className="storefront-category-heading-image"
                      />
                    )}
                  <h2 className="storefront-section-title">{category.name}</h2>
                </div>
                {customization.layout.showCategoryDescription && category.description && (
                  <p className="storefront-category-description">{category.description}</p>
                )}
                <div
                  className={`storefront-product-grid ${
                    customization.layout.productPresentation === 'GRID'
                      ? 'storefront-product-grid-compact'
                      : ''
                  }`}
                >
                  {category.products.map((product) =>
                    productCard(
                      product,
                      customization.layout.productPresentation === 'GRID'
                        ? 'compact'
                        : 'horizontal',
                      true,
                    ),
                  )}
                </div>
              </section>
            ))
          )}
        </main>
      );
      if (!sidebarCategoryNavigation || !categoryNavigation) {
        return <Fragment key={section}>{catalog}</Fragment>;
      }
      return (
        <div key={section} className="storefront-catalog-layout">
          <div className="storefront-catalog-sidebar">{categoryNavigation}</div>
          {catalog}
        </div>
      );
    }

    if (section === 'STORE_INFO' && customization.identity.aboutText) {
      return (
        <section key={section} className="storefront-store-info">
          <h2 className="storefront-section-title">Sobre a loja</h2>
          <p>{customization.identity.aboutText}</p>
        </section>
      );
    }

    return null;
  }

  const showSearchSummary =
    customization.layout.showSearch &&
    (deferredSearch.trim() || activeFilterCount > 0 || search !== deferredSearch);

  const cards = (menu?.cards ?? []).filter((card) => {
    if (card.kind === 'NOTICE' || card.kind === 'COUPON') return true;
    const product = productsById.get(card.productId);
    return (
      product &&
      !product.isSoldOut &&
      product.name === card.title &&
      (promotionalPrices.get(product.id) ??
        (card.from ? product.startingPrice : product.basePrice)) === card.price
    );
  });
  const hasBanners = cards.length > 0 && !showSearchSummary;
  const offerSection = (
    <StorefrontOffers
      offers={offers}
      storeOpen={storeOpen}
      onProductClick={openProduct}
      showImages={customization.layout.showProductImages}
      search={deferredSearch}
    />
  );
  const benefitsSection = (
    <StorefrontBenefits
      benefits={benefits}
      loyaltyHref={`/${storeSlug}/loyalty`}
      onOfferClick={scrollToOffers}
    />
  );
  async function openBanner(card: Exclude<MenuCard, { kind: 'NOTICE' | 'COUPON' }>) {
    const updated = await recheck.current();
    const fresh = updated?.cards.find((c) => c.id === card.id);
    const product = productsById.get(card.productId);
    if (
      !product ||
      !fresh ||
      fresh.kind !== card.kind ||
      fresh.productId !== card.productId ||
      fresh.price !== card.price ||
      fresh.title !== card.title
    ) {
      toast.error(
        !updated
          ? 'Não foi possível confirmar o preço. Tente novamente.'
          : card.kind === 'OFFER'
            ? 'Esta oferta não está mais disponível.'
            : 'Este produto mudou ou ficou indisponível. Atualize o cardápio.',
      );
      return;
    }
    openProduct(product);
    recordBannerTap(storeSlug, cartScopeId, fresh, !!cartHref?.startsWith('/q/'));
  }
  return (
    <>
      {customization.layout.showSearch && (
        <StorefrontSearch
          value={search}
          onChange={setSearch}
          inputRef={searchInputRef}
          onFilterClick={() => setFiltersOpen(true)}
          activeFilterCount={activeFilterCount}
          isBusy={search !== deferredSearch}
        />
      )}

      {hasBanners && (
        <MenuBanners
          key={cards.map((c) => c.id).join(',')}
          cards={cards}
          products={productsById}
          showImages={customization.layout.showProductImages}
          color={customization.palette.primary}
          onOpen={openBanner}
          coupon={{
            storeSlug,
            scope: cartScopeId,
            tableCart: cartHref?.startsWith('/q/') ? cartHref : undefined,
            fulfillment: couponFulfillment,
            scheduledFor: couponScheduledFor,
            verify: () => recheck.current(),
          }}
        />
      )}
      {!showSearchSummary && !hasBanners && benefitsSection}

      {showSearchSummary && (
        <div
          className={`storefront-search-summary ${search !== deferredSearch ? 'is-busy' : ''} ${
            search === deferredSearch && visibleProductCount === 0 ? 'sr-only' : ''
          }`}
          role="status"
          aria-live="polite"
          aria-atomic="true"
        >
          {search !== deferredSearch ? (
            <span className="storefront-search-summary-busy">Atualizando resultados…</span>
          ) : visibleProductCount === 0 ? (
            'Nenhum produto encontrado'
          ) : (
            <>
              {visibleProductCount}{' '}
              {visibleProductCount === 1 ? 'produto encontrado' : 'produtos encontrados'}
              {activeFilterCount > 0 && (
                <span className="storefront-search-summary-filters">
                  {' '}
                  · {activeFilterCount} {activeFilterCount === 1 ? 'filtro' : 'filtros'}
                </span>
              )}
            </>
          )}
        </div>
      )}

      {stickyCategoryNavigation && categoryNavigation}

      {closedNotice && (
        <p className="storefront-closed-notice" role="status">
          <Clock aria-hidden="true" />
          <span>{closedNotice}</span>
        </p>
      )}

      {/* Escondido, não desmontado, na busca: voltar não refaz o pedido ao servidor. */}
      {hasBanners ? (
        <div className="mb-shortcuts">
          {offers.length > 0 && (
            <button type="button" onClick={scrollToOffers}>
              Ofertas
            </button>
          )}
          {favoriteProductIdSet.size > 0 && !cartHref?.startsWith('/q/') && (
            <a href={`/${storeSlug}/favorites`}>Seus favoritos</a>
          )}
          {personalizationSlot && (
            <details>
              <summary>Peça de novo</summary>
              {personalizationSlot}
            </details>
          )}
        </div>
      ) : (
        <div hidden={Boolean(showSearchSummary)}>{personalizationSlot}</div>
      )}

      {missingForMinimum > 0 && (
        <div className="storefront-minimum-banner" role="status" aria-live="polite">
          <span>
            Faltam {formatCurrency(missingForMinimum)} para o pedido mínimo de{' '}
            {formatCurrency(effectiveMinOrder)}.
          </span>
        </div>
      )}

      {!hasBanners && offerSection}

      {customization.layout.sectionOrder.map((section) => (
        <Fragment key={section}>{renderSection(section)}</Fragment>
      ))}

      {hasBanners && (
        <>
          {offerSection}
          {benefitsSection}
        </>
      )}
      <ProductWindow
        ref={productWindow}
        render={(
          selectedProduct,
          selectedPromotionalPrice,
          selectedProductDetail,
          selectedProductDetailStatus,
          selectedProductDetailError,
        ) => (
          <ProductModal
            product={selectedProduct}
            detail={selectedProductDetail}
            detailStatus={selectedProductDetailStatus}
            detailError={selectedProductDetailError}
            onRetry={() => void loadProductDetail(selectedProduct, true)}
            onClose={closeProduct}
            storeOpen={storeOpen}
            isFavorite={favoriteProductIdSet.has(selectedProduct.id)}
            onFavoriteToggle={() => toggleFavorite(selectedProduct.id)}
            promotionalPrice={selectedPromotionalPrice}
            showAddedToast={false}
            onAdded={() => announceCartQuantity(selectedProduct)}
          />
        )}
      />

      <StorefrontFilters
        open={filtersOpen}
        onOpenChange={setFiltersOpen}
        sort={sort}
        onlyAvailable={onlyAvailable}
        onApply={(filters) => {
          setSort(filters.sort);
          setOnlyAvailable(filters.onlyAvailable);
        }}
      />

      <p className="sr-only" role="status" aria-live="polite">
        {cartAnnouncement}
      </p>

      <ScrollToTop />
      {/* Na loja a barra da sacola vem do layout das abas; a mesa não tem abas. */}
      {cartHref && <CartFab storeId={cartScopeId} href={cartHref} />}
    </>
  );
}

type ProductWindowHandle = {
  open: (product: PublicStorefrontProductSummaryDto, price: number | null) => void;
  update: (state: ProductDetailState) => void;
  close: () => void;
};

// Abrir e carregar as opções não deve renderizar todos os cartões do catálogo.
function ProductWindow({
  ref,
  render,
}: {
  ref: React.Ref<ProductWindowHandle>;
  render: (
    product: PublicStorefrontProductSummaryDto,
    price: number | null,
    detail: PublicStorefrontProductDetailDto | null,
    status: ProductDetailState['status'],
    error?: string,
  ) => ReactNode;
}) {
  const [selectedProduct, setSelectedProduct] = useState<PublicStorefrontProductSummaryDto | null>(
    null,
  );
  const [selectedPromotionalPrice, setSelectedPromotionalPrice] = useState<number | null>(null);
  const [productDetailState, setProductDetailState] = useState<ProductDetailState | null>(null);

  useImperativeHandle(
    ref,
    () => ({
      open(product, price) {
        setSelectedProduct(product);
        setSelectedPromotionalPrice(price);
      },
      update: setProductDetailState,
      close() {
        setSelectedProduct(null);
        setProductDetailState(null);
      },
    }),
    [],
  );
  const selectedProductDetail =
    selectedProduct &&
    productDetailState?.productId === selectedProduct.id &&
    productDetailState.status === 'success'
      ? productDetailState.detail
      : null;
  const selectedProductDetailStatus =
    selectedProduct && productDetailState?.productId === selectedProduct.id
      ? productDetailState.status
      : 'loading';
  const selectedProductDetailError =
    selectedProduct &&
    productDetailState?.productId === selectedProduct.id &&
    productDetailState.status === 'error'
      ? productDetailState.message
      : undefined;

  return selectedProduct
    ? render(
        selectedProduct,
        selectedPromotionalPrice,
        selectedProductDetail,
        selectedProductDetailStatus,
        selectedProductDetailError,
      )
    : null;
}
