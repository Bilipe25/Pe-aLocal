'use client';

import { ChevronDown, MapPin, Phone, Share2, Store } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { Suspense, useId, useState } from 'react';

import { ProductImage } from '@/components/storefront/product-image';
import {
  StorefrontBenefitsCard,
  type Streamed,
  type StorefrontLoyaltyProgress,
  useStreamedValue,
} from '@/components/storefront/storefront-benefits-card';
import { StorefrontShareButton } from '@/components/storefront/storefront-share-button';
import { WhatsAppGlyph } from '@/components/storefront/whatsapp-glyph';
import type { StoreStatusSummary, StoreWeekDay } from '@/features/stores/week-schedule';
import { formatZipCode, normalizePhone } from '@/lib/brazil';
import { formatCurrency } from '@/lib/utils';
import type { PublicStoreCouponDto } from '@/types/storefront';

export interface StorefrontMoreAddress {
  neighborhood: string;
  city: string;
  state: string;
  /** Ausentes quando a loja prefere não publicar o endereço completo. */
  street?: string;
  number?: string;
  complement?: string | null;
  zipCode?: string;
}

/** `verified`: cliente dentro da conta. `available`: dá para entrar. `null`: sem conta. */
export type StorefrontAccountState = 'verified' | 'available' | null;

export interface StorefrontMoreProps {
  storeId: string;
  storeSlug: string;
  storeName: string;
  about: string | null;
  logoUrl: string | null;
  logoAssetId: string | null;
  coverUrl: string | null;
  coverAssetId: string | null;
  shareUrl: string;
  phone: string | null;
  whatsapp: string | null;
  status: StoreStatusSummary;
  week: StoreWeekDay[];
  estimatedTime: string | null;
  deliveryEnabled: boolean;
  pickupEnabled: boolean;
  minDeliveryFee: number | null;
  minOrderValue: number;
  address: StorefrontMoreAddress | null;
  payments: string[];
  loyalty?: Streamed<StorefrontLoyaltyProgress | null>;
  coupons?: Streamed<PublicStoreCouponDto[]>;
  account?: Streamed<StorefrontAccountState>;
}

const NO_COUPONS: PublicStoreCouponDto[] = [];
const ABOUT_CLAMP_LENGTH = 110;

function capitalize(text: string) {
  return text.charAt(0).toLocaleUpperCase('pt-BR') + text.slice(1);
}

/** "Pix, dinheiro ou cartão no recebimento". */
export function paymentSentence(payments: string[]) {
  const sentence =
    payments.length > 1
      ? `${payments.slice(0, -1).join(', ')} ou ${payments[payments.length - 1]}`
      : (payments[0] ?? '');
  return capitalize(sentence);
}

function ShopCover({
  coverUrl,
  coverAssetId,
}: Pick<StorefrontMoreProps, 'coverUrl' | 'coverAssetId'>) {
  const [failed, setFailed] = useState(false);
  const src = coverAssetId ?? coverUrl;
  // Sem capa (ou com a foto fora do ar), fica a cor da loja.
  return (
    <div className="storefront-shop-cover" aria-hidden="true">
      {src && !failed ? (
        <Image
          src={src}
          unoptimized={!coverAssetId}
          fill
          sizes="(max-width: 639px) 100vw, 36rem"
          alt=""
          priority
          onError={() => setFailed(true)}
        />
      ) : null}
    </div>
  );
}

function ShopAbout({ text }: { text: string }) {
  const [expanded, setExpanded] = useState(false);
  const contentId = useId();
  const needsClamp = text.length > ABOUT_CLAMP_LENGTH;
  return (
    <div className="storefront-shop-about">
      <p id={contentId} className={needsClamp && !expanded ? 'is-clamped' : undefined}>
        {text}
      </p>
      {needsClamp && (
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={contentId}
          onClick={() => setExpanded((current) => !current)}
        >
          {expanded ? 'Ler menos' : 'Ler mais'}
        </button>
      )}
    </div>
  );
}

function WeekHours({ week }: { week: StoreWeekDay[] }) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  const today = week.find((day) => day.isToday);

  return (
    <div className="storefront-shop-hours">
      <button
        type="button"
        className="storefront-shop-row"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((current) => !current)}
      >
        <span className="storefront-shop-row-copy">
          <strong>Horário</strong>
          <span>
            {today?.hours
              ? `Hoje, das ${today.hours.open} às ${today.hours.close}`
              : 'Hoje a loja não abre'}
          </span>
        </span>
        <ChevronDown
          className={`storefront-shop-chevron ${open ? 'is-open' : ''}`}
          aria-hidden="true"
        />
        <span className="sr-only">{open ? 'Fechar a semana' : 'Ver a semana'}</span>
      </button>
      <ul id={listId} hidden={!open} aria-label="Horários da semana">
        {week.map((day) => (
          <li key={day.date} data-today={day.isToday ? '' : undefined}>
            <span>
              {day.name}
              {day.isToday && <em>Hoje</em>}
              {day.specialDate && (
                <small>
                  {day.specialDate}
                  {day.hours ? ' · horário especial' : ''}
                </small>
              )}
            </span>
            <span>{day.hours ? `${day.hours.open} às ${day.hours.close}` : 'Fechada'}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function AccountLink({
  account,
  catalogHref,
}: {
  account: Streamed<StorefrontAccountState>;
  catalogHref: string;
}) {
  const state = useStreamedValue(account);
  if (!state) return null;
  return state === 'verified' ? (
    <Link href={`${catalogHref}/account`}>Minha conta</Link>
  ) : (
    <Link href={`${catalogHref}/orders#entrar`}>Entrar na minha conta</Link>
  );
}

/** Aba "Loja": quem é a loja, os benefícios do cliente e as informações. */
export function StorefrontMore({
  storeId,
  storeSlug,
  storeName,
  about,
  logoUrl,
  logoAssetId,
  coverUrl,
  coverAssetId,
  shareUrl,
  phone,
  whatsapp,
  status,
  week,
  estimatedTime,
  deliveryEnabled,
  pickupEnabled,
  minDeliveryFee,
  minOrderValue,
  address,
  payments,
  loyalty = null,
  coupons = NO_COUPONS,
  account = null,
}: StorefrontMoreProps) {
  const catalogHref = `/${storeSlug}`;
  const whatsappNumber = whatsapp ? normalizePhone(whatsapp) : '';
  const phoneNumber = phone ? normalizePhone(phone) : '';
  const street = address?.street
    ? [`${address.street}, ${address.number}`, address.complement?.trim()]
        .filter(Boolean)
        .join(' - ')
    : null;
  const region = address
    ? `${address.neighborhood}, ${address.city} - ${address.state}${
        address.zipCode ? ` · CEP ${formatZipCode(address.zipCode)}` : ''
      }`
    : null;
  const mapHref = street
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
        `${street}, ${address?.neighborhood}, ${address?.city} - ${address?.state}, ${address?.zipCode}`,
      )}`
    : null;
  const facts = [
    estimatedTime ? { value: estimatedTime, label: 'Preparo' } : null,
    deliveryEnabled && minDeliveryFee !== null
      ? minDeliveryFee > 0
        ? { value: formatCurrency(minDeliveryFee), label: 'Entrega a partir de' }
        : { value: 'Grátis', label: 'Entrega' }
      : null,
    minOrderValue > 0 ? { value: formatCurrency(minOrderValue), label: 'Pedido mínimo' } : null,
  ].filter((fact): fact is NonNullable<typeof fact> => fact !== null);

  return (
    <main className="storefront-shop storefront-content-arrival">
      <header className="storefront-shop-header">
        <ShopCover coverUrl={coverUrl} coverAssetId={coverAssetId} />
        <span className="storefront-shop-logo">
          <ProductImage
            name={storeName}
            imageUrl={logoUrl}
            imageAssetId={logoAssetId}
            sizes="80px"
            width={192}
            priority
            loading="eager"
            fallback={<Store />}
          />
        </span>
        <h1>{storeName}</h1>
        <p className="storefront-shop-status" data-tone={status.tone}>
          <span aria-hidden="true" />
          <strong>{status.label}</strong>
          {status.detail && <span> · {status.detail}</span>}
        </p>
        {about && <ShopAbout text={about} />}
      </header>

      <div className="storefront-shop-actions" role="group" aria-label="Falar com a loja">
        {whatsappNumber && (
          <a href={`https://wa.me/${whatsappNumber}`} target="_blank" rel="noopener noreferrer">
            <WhatsAppGlyph />
            WhatsApp
          </a>
        )}
        {phoneNumber && (
          <a href={`tel:+${phoneNumber}`}>
            <Phone aria-hidden="true" />
            Ligar
          </a>
        )}
        {mapHref && (
          <a href={mapHref} target="_blank" rel="noopener noreferrer">
            <MapPin aria-hidden="true" />
            Mapa
          </a>
        )}
        <StorefrontShareButton
          storeName={storeName}
          shareUrl={shareUrl}
          className="storefront-shop-share"
          ariaLabel={`Compartilhar loja ${storeName}`}
        >
          <Share2 aria-hidden="true" />
          Compartilhar
        </StorefrontShareButton>
      </div>

      <StorefrontBenefitsCard
        storeId={storeId}
        storeSlug={storeSlug}
        loyalty={loyalty}
        coupons={coupons}
      />

      <section aria-labelledby="shop-info">
        <h2 id="shop-info" className="storefront-shop-heading">
          Informações da loja
        </h2>
        <div className="storefront-shop-card">
          {facts.length > 0 && (
            <dl className="storefront-shop-facts">
              {facts.map((fact) => (
                <div key={fact.label}>
                  <dt>{fact.label}</dt>
                  <dd>{fact.value}</dd>
                </div>
              ))}
            </dl>
          )}
          {week.some((day) => day.hours) && <WeekHours week={week} />}
          {(region || pickupEnabled) && (
            <div className="storefront-shop-row">
              <address className="storefront-shop-row-copy">
                {region && <strong>{street ?? region}</strong>}
                {street && <span>{region}</span>}
                {pickupEnabled &&
                  (region ? (
                    <span>Retirada no local disponível</span>
                  ) : (
                    <strong>Retirada no local disponível</strong>
                  ))}
              </address>
            </div>
          )}
          {payments.length > 0 && (
            <div className="storefront-shop-row">
              <span className="storefront-shop-row-copy">
                <strong>Pagamento</strong>
                <span>{paymentSentence(payments)}</span>
              </span>
            </div>
          )}
        </div>
      </section>

      <nav className="storefront-shop-links" aria-label="Conta e privacidade">
        <Suspense fallback={null}>
          <AccountLink account={account} catalogHref={catalogHref} />
        </Suspense>
        <Link href={`${catalogHref}/privacidade`}>Privacidade e seus dados</Link>
      </nav>
    </main>
  );
}
