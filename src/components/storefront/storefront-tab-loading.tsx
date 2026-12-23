import type { CSSProperties, ReactNode } from 'react';

type SkeletonElement = 'div' | 'span';

interface StorefrontSkeletonBlockProps {
  as?: SkeletonElement;
  className?: string;
  height?: string;
  width?: string;
}

function skeletonStyle(width?: string, height?: string): CSSProperties | undefined {
  if (!width && !height) return undefined;
  return {
    ...(width ? { '--skeleton-width': width } : {}),
    ...(height ? { '--skeleton-height': height } : {}),
  } as CSSProperties;
}

export function StorefrontSkeletonBlock({
  as: Element = 'span',
  className = '',
  height,
  width,
}: StorefrontSkeletonBlockProps) {
  return (
    <Element
      className={`storefront-skeleton-block ${className}`.trim()}
      style={skeletonStyle(width, height)}
    />
  );
}

export function StorefrontSkeletonLine({
  className = '',
  width,
}: Pick<StorefrontSkeletonBlockProps, 'className' | 'width'>) {
  return (
    <StorefrontSkeletonBlock className={`storefront-skeleton-line ${className}`} width={width} />
  );
}

export function StorefrontSkeletonCircle({
  className = '',
  size = '3rem',
}: {
  className?: string;
  size?: string;
}) {
  return (
    <StorefrontSkeletonBlock
      className={`storefront-skeleton-circle ${className}`}
      width={size}
      height={size}
    />
  );
}

function LoadingStatus({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className: string;
}) {
  return (
    <div className={className} role="status">
      <span className="sr-only">{label}</span>
      <div aria-hidden="true">{children}</div>
    </div>
  );
}

export function StorefrontSkeletonHeader({ title }: { title: string }) {
  return (
    <header className="storefront-loading-purchase-header">
      <StorefrontSkeletonBlock className="storefront-loading-back" />
      <StorefrontSkeletonCircle size="2.5rem" />
      <div className="storefront-loading-header-copy">
        <h1>{title}</h1>
        <StorefrontSkeletonLine width="7.5rem" />
      </div>
    </header>
  );
}

function MoreLoadingRow() {
  return (
    <div className="storefront-more-row storefront-loading-more-row">
      <StorefrontSkeletonCircle size="3rem" />
      <span className="storefront-loading-copy">
        <StorefrontSkeletonLine width="min(10rem, 72%)" />
        <StorefrontSkeletonLine width="min(13rem, 90%)" />
      </span>
      <StorefrontSkeletonBlock className="storefront-loading-chevron" />
    </div>
  );
}

export function StorefrontMoreLoading() {
  return (
    <LoadingStatus
      label="Carregando a loja…"
      className="storefront-shop storefront-page-bottom-safe storefront-route-loading"
    >
      <div className="storefront-shop-header">
        <StorefrontSkeletonBlock className="storefront-shop-cover" />
        <StorefrontSkeletonBlock className="storefront-shop-logo" />
        <StorefrontSkeletonLine width="min(11rem, 60%)" />
        <StorefrontSkeletonLine width="min(14rem, 75%)" />
      </div>
      <div className="storefront-shop-actions" data-loading-layout="shop-actions">
        {Array.from({ length: 4 }, (_, index) => (
          <StorefrontSkeletonBlock key={index} />
        ))}
      </div>
      {[
        { title: 'Seus benefícios', rows: 2 },
        { title: 'Informações da loja', rows: 4 },
      ].map(({ title, rows }) => (
        <section key={title}>
          <h2 className="storefront-shop-heading">{title}</h2>
          <div className="storefront-shop-card" data-loading-layout="shop-card">
            {Array.from({ length: rows }, (_, index) => (
              <div key={index} className="storefront-shop-row">
                <span className="storefront-shop-row-copy">
                  <StorefrontSkeletonLine width="45%" />
                  <StorefrontSkeletonLine width="75%" />
                </span>
              </div>
            ))}
          </div>
        </section>
      ))}
    </LoadingStatus>
  );
}

function CartItemLoading() {
  return (
    <article className="storefront-loading-cart-item">
      <StorefrontSkeletonBlock className="storefront-loading-cart-image" />
      <div className="storefront-loading-cart-copy">
        <StorefrontSkeletonLine width="78%" />
        <StorefrontSkeletonLine width="56%" />
        <div className="storefront-loading-cart-line-footer">
          <StorefrontSkeletonLine width="4.75rem" />
          <div className="storefront-loading-quantity">
            <StorefrontSkeletonCircle size="1.75rem" />
            <StorefrontSkeletonLine width="0.75rem" />
            <StorefrontSkeletonCircle size="1.75rem" />
          </div>
        </div>
      </div>
    </article>
  );
}

export function StorefrontCartLoading() {
  return (
    <LoadingStatus
      label="Preparando sua sacola…"
      className="storefront-cart-page storefront-page-bottom-safe storefront-route-loading"
    >
      <StorefrontSkeletonHeader title="Sua sacola" />
      <div className="storefront-cart-heading storefront-loading-cart-heading">
        <StorefrontSkeletonLine width="6.5rem" />
        <StorefrontSkeletonLine width="7.5rem" />
      </div>
      <div className="storefront-cart-layout storefront-loading-cart-layout">
        <section className="storefront-cart-items" aria-labelledby="loading-cart-items-title">
          <div className="storefront-cart-section-heading">
            <h2 id="loading-cart-items-title">Itens do pedido</h2>
          </div>
          <div className="storefront-loading-cart-list" data-loading-layout="cart-items">
            {Array.from({ length: 3 }, (_, index) => (
              <CartItemLoading key={index} />
            ))}
          </div>
        </section>
        <section className="storefront-loading-cart-summary" aria-label="Resumo da sacola">
          <h2>Resumo</h2>
          <div>
            <span>Subtotal</span>
            <StorefrontSkeletonLine width="4.5rem" />
          </div>
          <div className="is-total">
            <strong>Total</strong>
            <StorefrontSkeletonLine width="5.5rem" />
          </div>
          <StorefrontSkeletonBlock className="storefront-loading-cart-cta" />
        </section>
      </div>
    </LoadingStatus>
  );
}

/** Mesmo formato do pedido em destaque, com as linhas do tamanho do texto real. */
export function StorefrontFeaturedOrderLoading() {
  return (
    <div className="storefront-order-card is-featured" data-loading-item="order" aria-hidden="true">
      <div className="storefront-order-card-top">
        <StorefrontSkeletonLine width="6rem" />
        <StorefrontSkeletonLine width="4.5rem" />
      </div>
      <p className="storefront-order-card-status">
        <StorefrontSkeletonLine width="9.5rem" />
      </p>
      <p className="storefront-order-card-forecast">
        <StorefrontSkeletonLine width="13rem" />
      </p>
      <div className="storefront-order-progress">
        <span className="storefront-order-progress-bar">
          {Array.from({ length: 6 }, (_, index) => (
            <i key={index} />
          ))}
        </span>
        <span className="storefront-order-progress-ends">
          <StorefrontSkeletonLine width="3.5rem" />
          <StorefrontSkeletonLine width="3.5rem" />
        </span>
      </div>
      <div className="storefront-order-card-items">
        <StorefrontSkeletonBlock className="storefront-order-thumb" />
        <span>
          <span className="storefront-order-card-summary">
            <StorefrontSkeletonLine width="85%" />
          </span>
          <span className="storefront-order-card-meta">
            <StorefrontSkeletonLine width="60%" />
          </span>
        </span>
      </div>
    </div>
  );
}

function CompactOrderLoading() {
  return (
    <div className="storefront-order-card is-compact" data-loading-item="order">
      <StorefrontSkeletonBlock className="storefront-order-thumb" />
      <div className="storefront-order-card-copy">
        <span className="storefront-order-card-summary">
          <StorefrontSkeletonLine width="90%" />
        </span>
        <span className="storefront-order-card-meta">
          <StorefrontSkeletonLine width="70%" />
        </span>
      </div>
      <StorefrontSkeletonBlock className="storefront-order-pill" width="6.5rem" />
    </div>
  );
}

/** O único esqueleto da aba Pedidos. A quantidade vem dos pedidos lembrados no aparelho. */
export function StorefrontOrdersContentLoading({
  standalone = false,
  featured = true,
  compact = 2,
}: {
  standalone?: boolean;
  featured?: boolean;
  compact?: number;
}) {
  const content = (
    <div className="storefront-public-order-history" data-loading-layout="orders">
      {featured && (
        <div className="storefront-public-order-history-group">
          <h2>Em andamento</h2>
          <div className="storefront-public-order-history-list">
            <StorefrontFeaturedOrderLoading />
          </div>
        </div>
      )}
      {compact > 0 && (
        <div className="storefront-public-order-history-group">
          <h2>Pedidos anteriores</h2>
          <div className="storefront-public-order-history-list">
            {Array.from({ length: compact }, (_, index) => (
              <CompactOrderLoading key={index} />
            ))}
          </div>
        </div>
      )}
    </div>
  );

  if (!standalone) return content;
  return (
    <div role="status">
      <span className="sr-only">Carregando seus pedidos…</span>
      <div aria-hidden="true">{content}</div>
    </div>
  );
}

function ProductCardLoading() {
  return (
    <article className="storefront-loading-product-card">
      <StorefrontSkeletonBlock className="storefront-loading-product-image" />
      <div className="storefront-loading-product-copy">
        <StorefrontSkeletonLine width="82%" />
        <StorefrontSkeletonLine width="96%" />
        <StorefrontSkeletonLine width="64%" />
        <div className="storefront-loading-product-footer">
          <StorefrontSkeletonLine width="4.5rem" />
          <StorefrontSkeletonCircle size="2.25rem" />
        </div>
      </div>
    </article>
  );
}

export function StorefrontFavoritesLoading() {
  return (
    <LoadingStatus
      label="Carregando seus favoritos…"
      className="storefront-page-bottom-safe storefront-route-loading"
    >
      <div className="storefront-loading-page-shell">
        <StorefrontSkeletonHeader title="Favoritos" />
        <main className="storefront-favorites-main">
          <div className="storefront-favorites-grid" data-loading-layout="favorites-grid">
            {Array.from({ length: 4 }, (_, index) => (
              <ProductCardLoading key={index} />
            ))}
          </div>
        </main>
      </div>
    </LoadingStatus>
  );
}

export function StorefrontAccountLoading() {
  return (
    <LoadingStatus
      label="Carregando sua conta…"
      className="storefront-page-bottom-safe storefront-route-loading"
    >
      <div className="storefront-loading-page-shell">
        <StorefrontSkeletonHeader title="Minha conta" />
        <main
          className="storefront-orders-main storefront-loading-account"
          data-loading-layout="account"
        >
          <StorefrontSkeletonLine className="storefront-loading-account-name" width="9rem" />
          <p>Acesse seus pedidos, endereços e aparelhos conectados.</p>
          <div className="storefront-loading-account-actions">
            {['Meus pedidos', 'Meus endereços'].map((label) => (
              <div key={label} className="storefront-loading-account-row">
                <StorefrontSkeletonCircle size="1.5rem" />
                <strong>{label}</strong>
              </div>
            ))}
          </div>
        </main>
      </div>
    </LoadingStatus>
  );
}

/** Finalizar pedido: cabeçalho real e os blocos do formulário no lugar certo. */
/** Mesmo desenho do formulário real: dados, entrega, pagamento, itens e botão. */
function CheckoutFormShape() {
  return (
    <div className="storefront-finish">
      <div className="storefront-finish-main">
        <div className="storefront-finish-card">
          <StorefrontSkeletonLine width="6rem" />
          <StorefrontSkeletonBlock className="mt-4 block" height="3rem" />
          <StorefrontSkeletonBlock className="mt-4 block" height="3rem" />
        </div>
        <div className="storefront-finish-card">
          <StorefrontSkeletonLine width="8rem" />
          <StorefrontSkeletonLine className="mt-3 block" width="12rem" />
        </div>
        <div className="storefront-finish-card">
          <StorefrontSkeletonLine width="7rem" />
          <StorefrontSkeletonBlock className="mt-4 block" height="3.25rem" />
          <StorefrontSkeletonBlock className="mt-2 block" height="3.25rem" />
        </div>
      </div>
      <div className="storefront-finish-side">
        <div className="storefront-finish-card">
          <StorefrontSkeletonLine width="10rem" />
        </div>
        <div className="storefront-finish-bar">
          {/* Com o aviso embaixo, o botão nasce na altura do definitivo. */}
          <StorefrontSkeletonBlock className="block" height="3.375rem" />
          <p className="flex h-[1.18125rem] items-center justify-center">
            <StorefrontSkeletonLine width="11rem" />
          </p>
        </div>
      </div>
    </div>
  );
}

/** Só o formulário: a página já chegou e falta o código dele. */
export function StorefrontCheckoutFormLoading() {
  return (
    <LoadingStatus label="Abrindo a finalização do pedido…" className="storefront-route-loading">
      <CheckoutFormShape />
    </LoadingStatus>
  );
}

export function StorefrontCheckoutLoading() {
  return (
    <LoadingStatus
      label="Abrindo a finalização do pedido…"
      className="storefront-checkout-page storefront-route-loading"
    >
      <div className="storefront-checkout-shell" data-loading-layout="checkout">
        <StorefrontSkeletonHeader title="Finalizar pedido" />
        <main className="storefront-checkout-main">
          <CheckoutFormShape />
        </main>
      </div>
    </LoadingStatus>
  );
}

/** Acompanhamento do pedido: status, itens e pagamento, na ordem da tela. */
export function StorefrontTrackingLoading() {
  return (
    <LoadingStatus
      label="Carregando o acompanhamento do pedido…"
      className="storefront-page-bottom-safe storefront-route-loading"
    >
      <StorefrontSkeletonHeader title="Seu pedido" />
      <main className="storefront-tracking-main" data-loading-layout="tracking">
        <section className="storefront-tracking-card">
          <StorefrontSkeletonCircle size="3rem" />
          <StorefrontSkeletonLine className="mt-4 block" width="min(14rem, 70%)" />
          <StorefrontSkeletonLine className="mt-2 block" width="min(18rem, 90%)" />
          <div className="mt-5 grid grid-cols-4 gap-2">
            {Array.from({ length: 4 }, (_, index) => (
              <StorefrontSkeletonBlock key={index} className="block" height="0.375rem" />
            ))}
          </div>
        </section>
        <section className="storefront-tracking-card">
          <StorefrontSkeletonLine width="8rem" />
          {Array.from({ length: 3 }, (_, index) => (
            <div key={index} className="mt-4 flex items-center justify-between gap-4">
              <StorefrontSkeletonLine width="min(12rem, 60%)" />
              <StorefrontSkeletonLine width="4rem" />
            </div>
          ))}
        </section>
        <div className="storefront-tracking-info-grid">
          {[0, 1].map((card) => (
            <section key={card} className="storefront-tracking-card">
              <StorefrontSkeletonLine width="6rem" />
              <StorefrontSkeletonLine className="mt-3 block" width="90%" />
            </section>
          ))}
        </div>
      </main>
    </LoadingStatus>
  );
}

/** Subpáginas da conta e da fidelidade: cabeçalho com o nome e linhas da lista. */
export function StorefrontSubpageLoading({ title, rows = 3 }: { title: string; rows?: number }) {
  return (
    <LoadingStatus
      label={`Carregando ${title.toLocaleLowerCase('pt-BR')}…`}
      className="storefront-page-bottom-safe storefront-route-loading"
    >
      <div className="storefront-loading-page-shell">
        <StorefrontSkeletonHeader title={title} />
        <main className="storefront-orders-main" data-loading-layout="subpage">
          {Array.from({ length: rows }, (_, index) => (
            <MoreLoadingRow key={index} />
          ))}
        </main>
      </div>
    </LoadingStatus>
  );
}
