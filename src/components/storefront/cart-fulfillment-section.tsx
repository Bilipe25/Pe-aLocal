'use client';

import * as Dialog from '@radix-ui/react-dialog';
import { Bike, ChevronRight, MapPin, Store, X } from 'lucide-react';
import { useRef, useState, useEffect } from 'react';

import type { CartFulfillment } from '@/hooks/use-cart-fulfillment';
import { formatCurrency } from '@/lib/utils';
import { formatPostalCode } from '@/lib/checkout/postal-code';
import type { PublicDeliveryZoneDto } from '@/types/storefront';

function joinDetails(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(' · ');
}

export function feeLabel(fee: number) {
  return fee === 0 ? 'Grátis' : formatCurrency(fee);
}

interface CartFulfillmentSectionProps {
  fulfillment: CartFulfillment;
  lookupPostalCode?: (code: string, signal: AbortSignal) => Promise<PublicDeliveryZoneDto | string>;
  /** Taxa confirmada pelo servidor; `null` enquanto confirma ou sem bairro. */
  confirmedFee: number | null;
  /** A sacola já ganhou frete grátis: vale para qualquer bairro. */
  freeDelivery: boolean;
  /** A loja deixou de atender o bairro escolhido. */
  zoneUnavailable: boolean;
  /** O endereço salvo já define a região: mostra só entrega ou retirada. */
  hidePlace?: boolean;
  sheetOpen: boolean;
  onSheetOpenChange: (open: boolean) => void;
  onAnnounce: (message: string) => void;
}

/** "Entrega ou retirada" no topo da sacola, com o bairro logo abaixo. */
export function CartFulfillmentSection({
  fulfillment,
  lookupPostalCode,
  confirmedFee,
  freeDelivery,
  zoneUnavailable,
  hidePlace = false,
  sheetOpen,
  onSheetOpenChange,
  onAnnounce,
}: CartFulfillmentSectionProps) {
  const sectionRef = useRef<HTMLElement>(null);
  const { address, modality, needsZone, feeDependsOnAddress, options, zone } = fulfillment;
  const street = address?.street ? `${address.street}, ${address.number}` : null;
  const canChooseModality = options.deliveryEnabled && options.pickupEnabled;
  const byZone = options.deliveryFeeMode === 'ZONES';
  const zoneFee = (fee: number) => feeLabel(freeDelivery ? 0 : fee);

  function chooseModality(next: 'DELIVERY' | 'PICKUP') {
    if (next === modality) return;
    fulfillment.setModality(next);
    onAnnounce(next === 'PICKUP' ? 'Retirada na loja, sem taxa.' : 'Entrega escolhida.');
  }

  function chooseZone(next: PublicDeliveryZoneDto) {
    fulfillment.setZone(next.id);
    onSheetOpenChange(false);
    onAnnounce(`Entrega em ${next.name}. Taxa: ${zoneFee(next.fee)}.`);
  }

  return (
    <section
      ref={sectionRef}
      className="storefront-cart-fulfillment"
      aria-label="Como quer receber"
      data-modality={modality}
    >
      {canChooseModality && (
        <div className="storefront-cart-modality" role="group" aria-label="Entrega ou retirada">
          <button
            type="button"
            aria-pressed={modality === 'DELIVERY'}
            onClick={() => chooseModality('DELIVERY')}
          >
            <Bike aria-hidden="true" />
            Entrega
          </button>
          <button
            type="button"
            aria-pressed={modality === 'PICKUP'}
            onClick={() => chooseModality('PICKUP')}
          >
            <Store aria-hidden="true" />
            Retirada <small>grátis</small>
          </button>
        </div>
      )}

      {hidePlace ? null : modality === 'PICKUP' ? (
        <div className="storefront-cart-place">
          <MapPin aria-hidden="true" />
          <span>
            <strong>{options.pickupAddress ?? 'Retirada na loja'}</strong>
            <span>Você busca na loja · sem taxa</span>
          </span>
          {options.pickupMapHref && (
            <a href={options.pickupMapHref} target="_blank" rel="noopener noreferrer">
              Ver mapa<span className="sr-only"> (abre em outra página)</span>
            </a>
          )}
        </div>
      ) : byZone ? (
        <button
          type="button"
          className={['storefront-cart-place', (needsZone || zoneUnavailable) && 'is-missing']
            .filter(Boolean)
            .join(' ')}
          aria-haspopup="dialog"
          data-cart-place
          onClick={() => onSheetOpenChange(true)}
        >
          <MapPin aria-hidden="true" />
          <span>
            <strong>{zone ? (street ?? zone.name) : 'Escolha seu bairro'}</strong>
            <span>
              {zone && zoneUnavailable
                ? 'Sem entrega neste bairro agora'
                : zone
                  ? joinDetails(
                      street ? zone.name : address && `CEP ${formatPostalCode(address.postalCode)}`,
                      options.estimatedTime && (zone.estimatedTime ?? options.estimatedTime),
                      confirmedFee === null ? zoneFee(zone.fee) : feeLabel(confirmedFee),
                    )
                  : joinDetails(
                      options.estimatedTime,
                      freeDelivery
                        ? 'entrega grátis'
                        : options.minDeliveryFee === 0
                          ? 'entrega grátis em alguns bairros'
                          : `a partir de ${formatCurrency(options.minDeliveryFee)}`,
                    )}
            </span>
          </span>
          {zone ? <em>Trocar</em> : <ChevronRight aria-hidden="true" />}
        </button>
      ) : (
        <div className="storefront-cart-place">
          <MapPin aria-hidden="true" />
          <span>
            <strong>{street ?? 'Entrega no seu endereço'}</strong>
            <span>
              {joinDetails(
                options.estimatedTime,
                feeDependsOnAddress
                  ? 'taxa calculada pelo CEP'
                  : options.deliveryFeeMode === 'DISTANCE' && confirmedFee === null
                    ? 'calculando a taxa'
                    : feeLabel(confirmedFee ?? options.minDeliveryFee),
              )}
            </span>
          </span>
        </div>
      )}

      {byZone && (
        <Dialog.Root open={sheetOpen} onOpenChange={onSheetOpenChange}>
          <Dialog.Portal
            container={
              typeof document === 'undefined'
                ? undefined
                : document.querySelector<HTMLElement>('.storefront-theme')
            }
          >
            <Dialog.Overlay className="storefront-zone-overlay" />
            <Dialog.Content
              className="storefront-zone-sheet"
              onCloseAutoFocus={(event) => {
                // Quem abriu pode ter sumido (o botão muda depois da escolha).
                event.preventDefault();
                const section = sectionRef.current;
                (
                  section?.querySelector<HTMLElement>('[data-cart-place]') ??
                  section?.querySelector<HTMLElement>('[aria-pressed="true"]')
                )?.focus();
              }}
            >
              <header>
                <div>
                  <Dialog.Title>Onde vamos entregar?</Dialog.Title>
                  <Dialog.Description>A taxa depende da região.</Dialog.Description>
                </div>
                <Dialog.Close aria-label="Fechar lista de bairros">
                  <X aria-hidden="true" />
                </Dialog.Close>
              </header>
              <div className="storefront-zone-scroll">
                {lookupPostalCode && sheetOpen && (
                  <PostalLookup
                    lookup={lookupPostalCode}
                    knownCode={address?.postalCode ?? ''}
                    onChoose={chooseZone}
                  />
                )}
                <ul>
                  {options.deliveryZones.map((candidate) => {
                    const details = joinDetails(
                      options.estimatedTime && candidate.estimatedTime,
                      (candidate.minOrderValue ?? 0) > options.minOrderValue &&
                        `pedido mínimo ${formatCurrency(candidate.minOrderValue!)}`,
                    );
                    return (
                      <li key={candidate.id}>
                        <button
                          type="button"
                          aria-pressed={candidate.id === zone?.id}
                          onClick={() => chooseZone(candidate)}
                        >
                          <i aria-hidden="true" />
                          <span>
                            <strong>{candidate.name}</strong>
                            {details && <span>{details}</span>}
                          </span>
                          <b>{zoneFee(candidate.fee)}</b>
                        </button>
                      </li>
                    );
                  })}
                </ul>
                {options.pickupEnabled && (
                  <div className="storefront-zone-pickup">
                    <strong>Seu bairro não está na lista?</strong>
                    <p>Dá para pedir e buscar na loja, sem taxa.</p>
                    <button
                      type="button"
                      onClick={() => {
                        chooseModality('PICKUP');
                        onSheetOpenChange(false);
                      }}
                    >
                      <Store aria-hidden="true" />
                      Retirar na loja
                    </button>
                  </div>
                )}
              </div>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      )}
    </section>
  );
}

function PostalLookup({
  lookup,
  knownCode,
  onChoose,
}: {
  lookup: NonNullable<CartFulfillmentSectionProps['lookupPostalCode']>;
  /** CEP em uso: aparece preenchido para conferir ou trocar. */
  knownCode: string;
  onChoose: (zone: PublicDeliveryZoneDto) => void;
}) {
  const [code, setCode] = useState(knownCode);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  async function search() {
    if (code.length !== 8) {
      setMessage('Informe os 8 números do CEP.');
      return;
    }
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setMessage('');
    try {
      const result = await lookup(code, controller.signal);
      if (controller.signal.aborted) return;
      if (typeof result === 'string') setMessage(result);
      else onChoose(result);
    } catch {
      if (!controller.signal.aborted)
        setMessage('Não foi possível consultar o CEP. Tente de novo ou escolha um bairro.');
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return (
    <div className="storefront-postal-lookup">
      <label>
        CEP da entrega
        <input
          autoComplete="postal-code"
          inputMode="numeric"
          enterKeyHint="search"
          placeholder="00000-000"
          maxLength={9}
          value={formatPostalCode(code)}
          onChange={(e) => {
            active.current?.abort();
            setBusy(false);
            setMessage('');
            setCode(e.target.value.replace(/\D/g, '').slice(0, 8));
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void search();
            }
          }}
        />
      </label>
      <button
        type="button"
        className="storefront-primary-action"
        disabled={busy}
        onClick={() => void search()}
      >
        {busy ? 'Buscando…' : 'Buscar'}
      </button>
      <p role="status">{message}</p>
      <strong>Ou escolha seu bairro</strong>
    </div>
  );
}
