'use client';

import {
  ChevronRight,
  Gift,
  Heart,
  Home,
  LogIn,
  MapPin,
  Phone,
  Share2,
  ShieldCheck,
  Store,
  Ticket,
  UserRound,
} from 'lucide-react';
import Link from 'next/link';
import { Suspense, use, useEffect } from 'react';

import { StoreInfoSheet, type StoreInfoSheetProps } from '@/components/storefront/store-info-sheet';
import { ProductImage } from '@/components/storefront/product-image';
import { useStorefrontNewLook } from '@/components/storefront/storefront-look-context';
import { useOptionalStorefrontClientState } from '@/components/storefront/storefront-client-state-provider';
import { StorefrontMoreRowLoading } from '@/components/storefront/storefront-tab-loading';
import { StorefrontShareButton } from '@/components/storefront/storefront-share-button';
import { customerAvailabilityDetail } from '@/features/stores/availability';
import { normalizePhone } from '@/lib/brazil';
import { useFavoritesStore } from '@/stores/favorites-store';

type StorefrontMoreStoreInfo = Omit<StoreInfoSheetProps, 'trigger'>;

interface StorefrontMoreProps {
  storeId: string;
  storeSlug: string;
  storeName: string;
  logoUrl: string | null;
  logoAssetId: string | null;
  shareUrl: string;
  offerCount: number | Promise<number>;
  hasVerifiedConsumer: boolean | Promise<boolean>;
  /** A loja oferece conta de cliente (e a verificação está pronta). */
  consumerAccountAvailable?: boolean | Promise<boolean>;
  /** A loja oferece conta, mas a entrada ainda não está ligada: aparece como "Em breve". */
  consumerAccountPending?: boolean | Promise<boolean>;
  storeInfo: StorefrontMoreStoreInfo | Promise<StorefrontMoreStoreInfo>;
  loyaltyState?:
    | {
        progress: number;
        requiredOrders: number;
        availableRewards: number;
        promiseLabel?: string | null;
        nearestExpiryLabel?: string | null;
      }
    | null
    | Promise<{
        progress: number;
        requiredOrders: number;
        availableRewards: number;
        promiseLabel?: string | null;
        nearestExpiryLabel?: string | null;
      } | null>;
}

function useStreamedValue<T>(value: T | Promise<T>): T {
  return value instanceof Promise ? use(value) : value;
}

function MoreSectionHeader({
  icon: Icon,
  id,
  title,
}: {
  icon: typeof UserRound;
  id: string;
  title: string;
}) {
  return (
    <div className="storefront-more-section-heading">
      <Icon aria-hidden="true" />
      <h2 id={id}>{title}</h2>
    </div>
  );
}

function MoreRowContent({
  icon: Icon,
  title,
  description,
  badge,
  disabled = false,
}: {
  icon: typeof Heart;
  title: string;
  description: string;
  badge?: React.ReactNode;
  disabled?: boolean;
}) {
  return (
    <>
      <span className="storefront-more-row-icon" aria-hidden="true">
        <Icon />
      </span>
      <span className="storefront-more-row-copy">
        <strong>{title}</strong>
        <span>{description}</span>
      </span>
      <span className="storefront-more-row-trailing">
        {badge}
        {!disabled && <ChevronRight aria-hidden="true" />}
      </span>
    </>
  );
}

function FavoritesLink({ storeId, href }: { storeId: string; href: string }) {
  const shellState = useOptionalStorefrontClientState();
  const shellManagesStore = shellState?.storeId === storeId;
  const favoritesStoreId = useFavoritesStore((state) => state.storeId);
  const productIds = useFavoritesStore((state) => state.productIds);
  const setStore = useFavoritesStore((state) => state.setStore);
  const count = favoritesStoreId === storeId ? productIds.length : 0;

  useEffect(() => {
    if (shellManagesStore) return;
    setStore(storeId, []);
  }, [setStore, shellManagesStore, storeId]);

  return (
    <Link
      href={href}
      className="storefront-more-row"
      aria-label={
        count > 0
          ? `Favoritos, ${count} ${count === 1 ? 'produto salvo' : 'produtos salvos'}`
          : 'Favoritos, nenhum produto salvo'
      }
    >
      <MoreRowContent
        icon={Heart}
        title="Favoritos"
        description="Seus produtos salvos"
        badge={
          count > 0 ? (
            <span className="storefront-more-count" aria-hidden="true">
              {count > 99 ? '99+' : count}
            </span>
          ) : undefined
        }
      />
    </Link>
  );
}

function OffersLink({
  offerCount,
  catalogHref,
}: {
  offerCount: number | Promise<number>;
  catalogHref: string;
}) {
  const count = useStreamedValue(offerCount);
  // Cupons são códigos privados da loja e não têm lista pública: a linha só
  // aparece quando há ofertas para mostrar, e leva direto a elas no cardápio.
  if (count <= 0) return null;

  return (
    <Link
      href={`${catalogHref}#ofertas`}
      className="storefront-more-row storefront-content-arrival"
      aria-label={`Ofertas, ${count} ${count === 1 ? 'oferta disponível' : 'ofertas disponíveis'}`}
    >
      <MoreRowContent
        icon={Ticket}
        title="Ofertas"
        description="Veja os benefícios disponíveis hoje"
        badge={
          <span className="storefront-more-count" aria-hidden="true">
            {count > 99 ? '99+' : count}
          </span>
        }
      />
    </Link>
  );
}

function StoreInfoRow({
  storeInfo,
}: {
  storeInfo: StorefrontMoreStoreInfo | Promise<StorefrontMoreStoreInfo>;
}) {
  const info = useStreamedValue(storeInfo);

  return (
    <StoreInfoSheet
      {...info}
      trigger={
        <button type="button" className="storefront-more-row storefront-content-arrival">
          <MoreRowContent
            icon={Store}
            title="Sobre a loja"
            description="Horários, entrega e endereço"
          />
        </button>
      }
    />
  );
}

function WhatsAppGlyph() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12.05 2C6.53 2 2.06 6.47 2.06 11.99c0 1.76.46 3.47 1.33 4.98L2 22l5.17-1.36a9.95 9.95 0 0 0 4.88 1.24h.01c5.51 0 9.99-4.47 9.99-9.99A9.93 9.93 0 0 0 12.05 2Zm5.82 14.13c-.24.69-1.42 1.32-1.96 1.4-.5.07-1.14.1-1.84-.12a16.6 16.6 0 0 1-1.66-.61c-2.92-1.26-4.83-4.2-4.98-4.39-.14-.2-1.19-1.58-1.19-3.02 0-1.43.75-2.14 1.02-2.43.27-.29.58-.36.78-.36h.56c.18 0 .42-.07.66.5.24.58.83 2.01.9 2.16.07.14.12.31.02.5-.1.2-.14.31-.29.48-.14.17-.3.38-.43.51-.14.14-.29.3-.13.59.17.29.74 1.21 1.58 1.96 1.09.97 2 1.27 2.29 1.41.29.15.46.12.63-.07.17-.2.72-.84.92-1.13.19-.29.38-.24.65-.14.26.1 1.68.79 1.97.94.29.14.48.21.55.33.07.12.07.69-.17 1.38Z" />
    </svg>
  );
}

/** Cartão da loja no topo: status de agora e contato a um toque. */
function StoreStatusCard({
  storeInfo,
  storeName,
  logoUrl,
  logoAssetId,
}: {
  storeInfo: StorefrontMoreStoreInfo | Promise<StorefrontMoreStoreInfo>;
  storeName: string;
  logoUrl: string | null;
  logoAssetId: string | null;
}) {
  const info = useStreamedValue(storeInfo);
  const isOpen = info.availability?.acceptingOrders ?? false;
  const whatsapp = info.whatsapp ? normalizePhone(info.whatsapp) : '';
  const phone = info.phone ? normalizePhone(info.phone) : '';

  return (
    <section className="storefront-more-store storefront-content-arrival" aria-label="A loja agora">
      <div className="storefront-more-store-main">
        <span className="storefront-more-logo">
          <ProductImage
            name={storeName}
            imageUrl={logoUrl}
            imageAssetId={logoAssetId}
            sizes="64px"
            width={96}
            priority
            loading="eager"
            fallback={<Store />}
          />
        </span>
        <div className="storefront-more-store-copy">
          <strong>{storeName}</strong>
          {info.availability ? (
            <span className={`storefront-more-store-status ${isOpen ? 'is-open' : 'is-closed'}`}>
              <span aria-hidden="true" />
              {isOpen ? 'Aberta agora' : 'Fechada'}
              <small>{customerAvailabilityDetail(info.availability)}</small>
            </span>
          ) : null}
        </div>
      </div>
      {whatsapp || phone ? (
        <div className="storefront-more-store-actions">
          {whatsapp ? (
            <a
              className="storefront-more-store-action is-whatsapp"
              href={`https://wa.me/${whatsapp}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              <WhatsAppGlyph />
              WhatsApp
            </a>
          ) : null}
          {phone ? (
            <a className="storefront-more-store-action" href={`tel:+${phone}`}>
              <Phone aria-hidden="true" />
              Ligar
            </a>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

function ConsumerAccountSection({
  hasVerifiedConsumer,
  consumerAccountAvailable,
  consumerAccountPending,
  catalogHref,
}: {
  hasVerifiedConsumer: boolean | Promise<boolean>;
  consumerAccountAvailable: boolean | Promise<boolean>;
  consumerAccountPending: boolean | Promise<boolean>;
  catalogHref: string;
}) {
  const verified = useStreamedValue(hasVerifiedConsumer);
  const accountAvailable = useStreamedValue(consumerAccountAvailable);
  const accountPending = useStreamedValue(consumerAccountPending);
  const newLook = useStorefrontNewLook();

  if (verified) {
    return (
      <section
        className="storefront-more-group storefront-content-arrival"
        aria-labelledby="more-your-data"
      >
        <MoreSectionHeader icon={UserRound} id="more-your-data" title="Seus dados" />
        <div className="storefront-more-list">
          {newLook ? (
            <Link href={`${catalogHref}/account`} className="storefront-more-row">
              <MoreRowContent
                icon={UserRound}
                title="Minha conta"
                description="E-mail, aparelhos conectados e sair"
              />
            </Link>
          ) : null}
          <Link href={`${catalogHref}/account/addresses`} className="storefront-more-row">
            <MoreRowContent
              icon={MapPin}
              title="Meus endereços"
              description="Gerencie seus endereços de entrega"
            />
          </Link>
        </div>
      </section>
    );
  }

  if (!accountAvailable) {
    if (!newLook || !accountPending) return null;
    return (
      <section className="storefront-more-group" aria-labelledby="more-account">
        <MoreSectionHeader icon={UserRound} id="more-account" title="Sua conta" />
        <div className="storefront-more-list">
          <div className="storefront-more-row is-disabled">
            <MoreRowContent
              icon={LogIn}
              title="Entrar"
              description="Seus pedidos ficam guardados neste aparelho"
              badge={<span className="storefront-more-coming-soon">Em breve</span>}
              disabled
            />
          </div>
        </div>
      </section>
    );
  }

  return (
    <section
      className="storefront-more-group storefront-content-arrival"
      aria-labelledby="more-account"
    >
      <MoreSectionHeader icon={UserRound} id="more-account" title="Sua conta" />
      <div className="storefront-more-list">
        <Link href={`${catalogHref}/orders#entrar`} className="storefront-more-row">
          <MoreRowContent
            icon={LogIn}
            title="Entrar"
            description="Veja seus pedidos e endereços em qualquer aparelho"
          />
        </Link>
      </div>
    </section>
  );
}

export function StorefrontMore({
  storeId,
  storeSlug,
  storeName,
  logoUrl,
  logoAssetId,
  shareUrl,
  offerCount,
  hasVerifiedConsumer,
  consumerAccountAvailable = false,
  consumerAccountPending = false,
  storeInfo,
  loyaltyState = null,
}: StorefrontMoreProps) {
  const catalogHref = `/${storeSlug}`;

  return (
    <main className="storefront-more-main storefront-content-arrival">
      <header className="storefront-more-header">
        <Link
          href={catalogHref}
          className="storefront-more-home"
          aria-label={`Ir para o cardápio de ${storeName}`}
        >
          <Home aria-hidden="true" />
        </Link>
        <div className="storefront-more-heading-copy">
          <h1>Mais</h1>
        </div>
      </header>

      <Suspense fallback={<StorefrontMoreRowLoading label="Carregando a loja…" />}>
        <StoreStatusCard
          storeInfo={storeInfo}
          storeName={storeName}
          logoUrl={logoUrl}
          logoAssetId={logoAssetId}
        />
      </Suspense>

      <section className="storefront-more-group" aria-labelledby="more-for-you">
        <MoreSectionHeader icon={UserRound} id="more-for-you" title="Para você" />
        <div className="storefront-more-list">
          <FavoritesLink storeId={storeId} href={`${catalogHref}/favorites`} />
          <Suspense fallback={<StorefrontMoreRowLoading label="Carregando ofertas…" />}>
            <OffersLink offerCount={offerCount} catalogHref={catalogHref} />
          </Suspense>
          <Suspense fallback={<StorefrontMoreRowLoading label="Carregando fidelidade…" />}>
            <LoyaltyLink
              state={loyaltyState}
              href={`${catalogHref}/loyalty`}
              hasVerifiedConsumer={hasVerifiedConsumer}
              consumerAccountAvailable={consumerAccountAvailable}
            />
          </Suspense>
        </div>
      </section>

      <Suspense fallback={null}>
        <ConsumerAccountSection
          hasVerifiedConsumer={hasVerifiedConsumer}
          consumerAccountAvailable={consumerAccountAvailable}
          consumerAccountPending={consumerAccountPending}
          catalogHref={catalogHref}
        />
      </Suspense>

      <section className="storefront-more-group" aria-labelledby="more-store">
        <MoreSectionHeader icon={Store} id="more-store" title="A loja" />
        <div className="storefront-more-list">
          <Suspense fallback={<StorefrontMoreRowLoading label="Carregando informações da loja…" />}>
            <StoreInfoRow storeInfo={storeInfo} />
          </Suspense>
          <StorefrontShareButton
            storeName={storeName}
            shareUrl={shareUrl}
            className="storefront-more-row"
            ariaLabel={`Compartilhar loja ${storeName}`}
          >
            <MoreRowContent
              icon={Share2}
              title="Compartilhar loja"
              description="Envie para alguém"
            />
          </StorefrontShareButton>
          <Link href={`${catalogHref}/privacidade`} className="storefront-more-row">
            <MoreRowContent
              icon={ShieldCheck}
              title="Privacidade"
              description="Seus dados e como pedir para apagar"
            />
          </Link>
        </div>
      </section>
    </main>
  );
}

function LoyaltyLink({
  state,
  href,
  hasVerifiedConsumer,
  consumerAccountAvailable,
}: {
  state: StorefrontMoreProps['loyaltyState'];
  href: string;
  hasVerifiedConsumer: boolean | Promise<boolean>;
  consumerAccountAvailable: boolean | Promise<boolean>;
}) {
  const newLook = useStorefrontNewLook();
  const loyalty = useStreamedValue(state);
  const verified = useStreamedValue(hasVerifiedConsumer);
  const accountAvailable = useStreamedValue(consumerAccountAvailable);
  if (!loyalty) return null;
  const description = loyalty.availableRewards
    ? `${loyalty.availableRewards} ${loyalty.availableRewards === 1 ? 'benefício disponível' : 'benefícios disponíveis'}${loyalty.nearestExpiryLabel ? ` · use até ${loyalty.nearestExpiryLabel}` : ''}`
    : loyalty.progress > 0
      ? `${loyalty.progress} de ${loyalty.requiredOrders} pedidos${loyalty.promiseLabel ? ` · ${loyalty.promiseLabel}` : ''}`
      : 'Faça seus pedidos e ganhe benefícios';
  return (
    <Link href={href} className="storefront-more-row storefront-content-arrival">
      <MoreRowContent
        icon={Gift}
        title="Fidelidade"
        description={description}
        badge={
          // Sem poder entrar, ninguém junta pontos ainda: a página explica.
          newLook && !verified && !accountAvailable ? (
            <span className="storefront-more-coming-soon">Em breve</span>
          ) : undefined
        }
      />
    </Link>
  );
}
