'use client';

import * as Dialog from '@radix-ui/react-dialog';
import { Minus, Plus, X } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';

import { priceGroupedSelections } from '@/domain/catalog/option-pricing';
import { OptionGroupSelector } from '@/components/storefront/option-group-selector';
import { ProductImage } from '@/components/storefront/product-image';
import { revealOptionGroup } from '@/components/storefront/reveal-option-group';
import { useStorefrontNewLook } from '@/components/storefront/storefront-look-context';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { formatCurrency } from '@/lib/utils';
import {
  minimumRequiredOptionsPrice,
  hasIncompleteOptions,
  offerMatchesSearch,
  offerStartingPrice,
} from '@/features/storefront/offer-presentation';
import {
  MAX_CART_ITEM_QUANTITY,
  useCartStore,
  type CartComboComponent,
  type CartItem,
  type SelectedOption,
} from '@/stores/cart-store';
import type {
  PublicStorefrontOfferDto,
  PublicStorefrontProductSummaryDto,
} from '@/types/storefront';

export function StorefrontOffers({
  offers,
  storeOpen,
  onProductClick,
  showImages = true,
  search = '',
}: {
  offers: PublicStorefrontOfferDto[];
  storeOpen: boolean | null;
  showImages?: boolean;
  search?: string;
  onProductClick: (product: PublicStorefrontProductSummaryDto, promotionalPrice?: number) => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  function restoreOfferFocus() {
    requestAnimationFrame(() => triggerRef.current?.focus());
  }
  const [selectedCombo, setSelectedCombo] = useState<Extract<
    PublicStorefrontOfferDto,
    { kind: 'COMBO' }
  > | null>(null);
  const [selectedFlexibleCombo, setSelectedFlexibleCombo] = useState<Extract<
    PublicStorefrontOfferDto,
    { kind: 'FLEXIBLE_COMBO' }
  > | null>(null);
  const matchingOffers = offers.filter((offer) => offerMatchesSearch(offer, search));
  const visibleOffers = showAll || search.trim() ? matchingOffers : matchingOffers.slice(0, 6);
  if (matchingOffers.length === 0) return null;
  return (
    <>
      <section
        id="ofertas"
        className="storefront-category-section storefront-offers-section"
        aria-labelledby="storefront-offers-title"
      >
        <div className="storefront-category-header">
          <div>
            <h2 id="storefront-offers-title" className="storefront-section-title">
              Ofertas
            </h2>
            <p className="storefront-offers-intro">
              Escolha sua oferta e personalize os adicionais.
            </p>
          </div>
          {matchingOffers.length > 6 && !search.trim() && (
            <button
              type="button"
              className="storefront-offers-toggle"
              aria-expanded={showAll}
              aria-controls="storefront-offers-list"
              onClick={() => setShowAll((current) => !current)}
            >
              {showAll ? 'Ver destaques' : `Ver todas (${matchingOffers.length})`}
            </button>
          )}
        </div>
        <ul
          id="storefront-offers-list"
          className={
            showAll || search.trim()
              ? 'storefront-offers-track is-expanded'
              : 'storefront-offers-track'
          }
        >
          {visibleOffers.map((offer) => {
            if (offer.kind === 'AUTOMATIC')
              return (
                <li key={offer.id}>
                  <article className="storefront-offer-card">
                    {showImages && offer.imageUrl && (
                      <div className="storefront-offer-media">
                        <ProductImage
                          name={offer.name}
                          imageUrl={offer.imageUrl}
                          imageAssetId={offer.imageAssetId}
                          width={384}
                          sizes="(max-width: 639px) 76vw, 280px"
                        />
                      </div>
                    )}
                    <div className="storefront-offer-copy">
                      <h3 className="storefront-offer-name">{offer.name}</h3>
                      <p className="storefront-offer-prices">
                        <strong>{offer.benefitLabel}</strong>
                      </p>
                      {offer.description && (
                        <p className="storefront-offer-description">{offer.description}</p>
                      )}
                      <details>
                        <summary className="storefront-offer-action">Ver condições</summary>
                        <ul>
                          {offer.conditions?.map((condition) => (
                            <li key={condition}>{condition}</li>
                          ))}
                        </ul>
                        <p>Aplicação automática na sacola. Adicionais são cobrados à parte.</p>
                      </details>
                      {offer.product && (
                        <button
                          type="button"
                          className="storefront-offer-action"
                          onClick={() => onProductClick(offer.product!)}
                        >
                          Ver produto
                        </button>
                      )}
                    </div>
                  </article>
                </li>
              );
            const product = offer.kind === 'PRODUCT_PROMOTION' ? offer.product : null;
            const comboOffer = offer.kind === 'PRODUCT_PROMOTION' ? null : offer;
            const name = offer.kind === 'PRODUCT_PROMOTION' ? offer.product.name : offer.name;
            const imageUrl =
              offer.kind === 'PRODUCT_PROMOTION'
                ? (offer.imageUrl ?? offer.product.imageUrl)
                : offer.imageUrl;
            const imageAssetId =
              offer.kind === 'PRODUCT_PROMOTION'
                ? (offer.imageAssetId ?? offer.product.imageAssetId)
                : offer.imageAssetId;
            const description =
              comboOffer?.description ||
              (offer.kind === 'COMBO'
                ? offer.components
                    .map((component) => `${component.quantity}× ${component.product.name}`)
                    .join(' · ')
                : offer.kind === 'FLEXIBLE_COMBO'
                  ? offer.groups.map((group) => `${group.quantity}× ${group.name}`).join(' · ')
                  : product!.description);
            const startingPrice = offerStartingPrice(offer);
            const variablePrice =
              offer.kind === 'FLEXIBLE_COMBO' || startingPrice > offer.offerPrice;
            return (
              <li key={`${offer.kind}-${offer.id}`}>
                <button
                  type="button"
                  onClick={(event) => {
                    triggerRef.current = event.currentTarget;
                    if (offer.kind === 'COMBO') setSelectedCombo(offer);
                    else if (offer.kind === 'FLEXIBLE_COMBO') setSelectedFlexibleCombo(offer);
                    else
                      onProductClick(
                        offer.product,
                        offer.modalities?.length ||
                          offer.requiresVerifiedIdentity ||
                          offer.limitedAvailability
                          ? undefined
                          : offer.offerPrice,
                      );
                  }}
                  className="storefront-offer-card"
                >
                  {showImages && (
                    <div className="storefront-offer-media">
                      <ProductImage
                        name={name}
                        imageUrl={imageUrl}
                        imageAssetId={imageAssetId}
                        width={384}
                        sizes="(max-width: 639px) 76vw, 280px"
                      />
                    </div>
                  )}
                  <div className="storefront-offer-copy">
                    {offer.savings > 0 && !variablePrice && (
                      <span className="storefront-offer-saving">
                        Economize {formatCurrency(offer.savings)}
                      </span>
                    )}
                    <h3 className="storefront-offer-name">{name}</h3>
                    <p className="storefront-offer-description">{description}</p>
                    {offer.requiresVerifiedIdentity && <p>Requer acesso confirmado.</p>}
                    {!!offer.modalities?.length && <p>{offer.conditions?.[0]}</p>}
                    {offer.limitedAvailability && <p>Usos limitados. Confira na sacola.</p>}
                    <p className="storefront-offer-prices">
                      {!variablePrice && offer.regularPrice > startingPrice && (
                        <span className="storefront-price-previous">
                          <span className="sr-only">Preço anterior: </span>
                          {formatCurrency(offer.regularPrice)}
                        </span>
                      )}
                      <strong>
                        {variablePrice && (
                          <span className="storefront-offer-from">A partir de </span>
                        )}
                        <span className="sr-only">Preço da oferta: </span>
                        {formatCurrency(startingPrice)}
                      </strong>
                    </p>
                    <span className="storefront-offer-action">
                      {offer.kind === 'PRODUCT_PROMOTION'
                        ? 'Ver produto'
                        : offer.kind === 'FLEXIBLE_COMBO'
                          ? 'Montar combo'
                          : 'Escolher opções'}
                    </span>
                  </div>
                </button>
                {!!offer.conditions?.length && (
                  <details className="storefront-offer-conditions">
                    <summary>Condições da oferta</summary>
                    <ul>
                      {offer.conditions.map((condition) => (
                        <li key={condition}>{condition}</li>
                      ))}
                    </ul>
                  </details>
                )}
              </li>
            );
          })}
        </ul>
      </section>
      {selectedCombo && (
        <ComboConfigurator
          offer={selectedCombo}
          storeOpen={storeOpen}
          onClose={() => {
            setSelectedCombo(null);
            restoreOfferFocus();
          }}
        />
      )}
      {selectedFlexibleCombo && (
        <FlexibleComboConfigurator
          offer={selectedFlexibleCombo}
          storeOpen={storeOpen}
          onClose={() => {
            setSelectedFlexibleCombo(null);
            restoreOfferFocus();
          }}
        />
      )}
    </>
  );
}

type ComboOffer = Extract<PublicStorefrontOfferDto, { kind: 'COMBO' | 'FLEXIBLE_COMBO' }>;
type ConfiguratorProps<T extends ComboOffer = ComboOffer> = {
  offer: T;
  storeOpen: boolean | null;
  onClose: () => void;
  cartItem?: CartItem;
};

export function FlexibleComboConfigurator(
  props: ConfiguratorProps<Extract<ComboOffer, { kind: 'FLEXIBLE_COMBO' }>>,
) {
  return <IndividualComboConfigurator {...props} />;
}

export function ComboConfigurator(
  props: ConfiguratorProps<Extract<ComboOffer, { kind: 'COMBO' }>>,
) {
  return <IndividualComboConfigurator {...props} />;
}

function IndividualComboConfigurator({ offer, storeOpen, onClose, cartItem }: ConfiguratorProps) {
  const addItem = useCartStore((state) => state.addItem);
  const updateItem = useCartStore((state) => state.updateItem);
  const removeQuantity = useCartStore((state) => state.removeQuantity);
  const [quantity, setQuantity] = useState(cartItem?.quantity ?? 1);
  const newLook = useStorefrontNewLook();
  const [showMissing, setShowMissing] = useState(false);
  const optionsRef = useRef<HTMLDivElement>(null);
  const groups = useMemo(
    () =>
      offer.kind === 'FLEXIBLE_COMBO'
        ? offer.groups
        : offer.components.map((component) => ({
            groupId: component.comboItemId,
            name: component.product.name,
            quantity: component.quantity,
            choices: [
              { choiceId: component.comboItemId, priceDelta: 0, product: component.product },
            ],
          })),
    [offer],
  );
  const slots = useMemo(
    () =>
      groups.flatMap((group) =>
        Array.from({ length: group.quantity }, (_, unitIndex) => ({
          key: `${group.groupId}:${unitIndex}`,
          group,
          unitIndex,
        })),
      ),
    [groups],
  );
  function previousComponent(slot: (typeof slots)[number]) {
    return cartItem?.comboComponents?.find((component) =>
      component.unitIndex !== undefined
        ? component.groupId === slot.group.groupId && component.unitIndex === slot.unitIndex
        : slot.group.choices.some((choice) => choice.choiceId === component.comboItemId),
    );
  }
  const [choices, setChoices] = useState(
    () =>
      new Map(
        slots.map((slot) => {
          const previous = previousComponent(slot);
          const choice =
            slot.group.choices.find((candidate) => candidate.choiceId === previous?.comboItemId) ??
            [...slot.group.choices].sort(
              (a, b) =>
                a.priceDelta +
                minimumRequiredOptionsPrice(a.product) -
                b.priceDelta -
                minimumRequiredOptionsPrice(b.product),
            )[0];
          return [slot.key, choice?.choiceId ?? ''];
        }),
      ),
  );
  const [selected, setSelected] = useState(() => {
    const result = new Map<string, Map<string, SelectedOption[]>>();
    for (const slot of slots) {
      const previous = previousComponent(slot);
      const choice = slot.group.choices.find(
        (candidate) => candidate.choiceId === previous?.comboItemId,
      );
      if (choice && previous)
        result.set(
          slot.key,
          new Map(
            choice.product.optionGroups.map((group) => [
              group.id,
              previous.selectedOptions.filter((option) =>
                group.options.some((candidate) => candidate.id === option.id),
              ),
            ]),
          ),
        );
    }
    return result;
  });
  const [notes, setNotes] = useState(
    () => new Map(slots.map((slot) => [slot.key, previousComponent(slot)?.notes ?? ''])),
  );
  const chosen = slots.map((slot) => ({
    ...slot,
    choice: slot.group.choices.find((choice) => choice.choiceId === choices.get(slot.key)),
  }));
  const componentOptions: CartComboComponent[] = chosen.flatMap((slot) =>
    slot.choice
      ? [
          {
            comboItemId: slot.choice.choiceId,
            groupId: slot.group.groupId,
            unitIndex: slot.unitIndex,
            productId: slot.choice.product.id,
            productName: slot.choice.product.name,
            quantity: 1,
            notes: slot.choice.product.allowNotes ? (notes.get(slot.key) ?? '') : '',
            selectedOptions: priceGroupedSelections(
              slot.choice.product.optionGroups,
              selected.get(slot.key) ?? new Map<string, SelectedOption[]>(),
            ),
          },
        ]
      : [],
  );
  const missingRequired = chosen.some(
    (slot) => !slot.choice || hasIncompleteOptions(slot.choice.product, selected.get(slot.key)),
  );
  /** Sem o produto do item não há o que escolher: aí o botão continua desligado. */
  const missingProduct = chosen.some((slot) => !slot.choice);
  const regularBasePrice = chosen.reduce(
    (total, slot) => total + (slot.choice?.product.basePrice ?? 0),
    0,
  );
  const unitPrice =
    offer.offerPrice +
    chosen.reduce((total, slot) => total + (slot.choice?.priceDelta ?? 0), 0) +
    componentOptions.reduce(
      (total, component) =>
        total + component.selectedOptions.reduce((sum, option) => sum + option.price, 0),
      0,
    );
  const portalContainer =
    typeof document === 'undefined'
      ? undefined
      : (document.querySelector<HTMLElement>('.storefront-theme') ?? undefined);

  function changeChoice(key: string, choiceId: string) {
    setChoices((current) => new Map(current).set(key, choiceId));
    setSelected((current) => {
      const next = new Map(current);
      next.delete(key);
      return next;
    });
    setNotes((current) => new Map(current).set(key, ''));
  }
  function updateOptions(key: string, groupId: string, options: SelectedOption[]) {
    setSelected((current) =>
      new Map(current).set(key, new Map(current.get(key) ?? []).set(groupId, options)),
    );
  }
  function revealFirstMissingGroup() {
    setShowMissing(true);
    const slotIndex = chosen.findIndex(
      (slot) => slot.choice && hasIncompleteOptions(slot.choice.product, selected.get(slot.key)),
    );
    const slot = chosen[slotIndex];
    const group = slot?.choice?.product.optionGroups.find((candidate) => {
      const count = selected.get(slot.key)?.get(candidate.id)?.length ?? 0;
      return candidate.isRequired
        ? count < Math.max(1, candidate.minSelections)
        : count > 0 && count < candidate.minSelections;
    });
    // O mesmo grupo pode aparecer em vários itens do combo: procura só dentro do item certo.
    revealOptionGroup(optionsRef.current?.children[slotIndex], group?.id);
  }
  function saveCombo() {
    if (!storeOpen || missingProduct) return;
    if (missingRequired) {
      if (newLook) revealFirstMissingGroup();
      return;
    }
    const nextItem = {
      kind: 'COMBO' as const,
      comboId: offer.id,
      comboComponents: componentOptions,
      productId: offer.id,
      productName: offer.name,
      basePrice: regularBasePrice,
      quantity,
      notes: '',
      selectedOptions: componentOptions.flatMap((component) => component.selectedOptions),
      unitPrice,
      imageUrl: offer.imageUrl,
      imageAssetId: offer.imageAssetId,
      imageAlt: offer.name,
    };
    if (cartItem) {
      const result = updateItem(cartItem.id, nextItem);
      if (result.status === 'quantity-limit')
        return toast.error('A alteração ultrapassa o limite de 99 combos iguais.');
      if (result.status === 'not-found') {
        toast.error('Este combo não está mais na sacola.');
        onClose();
        return;
      }
      toast.success('Combo atualizado na sacola.');
    } else {
      const result = addItem(nextItem);
      if (result.quantityAdded === 0) return toast.error('Limite de 99 combos atingido.');
      toast.success('Combo adicionado à sacola', {
        description: `${result.quantityAdded} ${result.quantityAdded === 1 ? 'unidade' : 'unidades'} de ${offer.name}.`,
        action: {
          label: 'Desfazer',
          onClick: () => removeQuantity(result.itemId, result.quantityAdded),
        },
      });
    }
    onClose();
  }
  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal container={portalContainer}>
        <Dialog.Overlay className="storefront-product-modal-overlay" />
        <Dialog.Content className="storefront-product-modal storefront-combo-modal">
          <div className="storefront-product-modal-actions storefront-combo-actions">
            <span aria-hidden="true">{offer.name}</span>
            <Dialog.Close
              aria-label={`Fechar configuração de ${offer.name}`}
              className="storefront-product-modal-close"
            >
              <X aria-hidden="true" />
            </Dialog.Close>
          </div>
          <div className="storefront-product-modal-scroll">
            <div className="storefront-product-modal-header">
              <div className="storefront-product-modal-heading">
                <Dialog.Title className="storefront-product-modal-title">{offer.name}</Dialog.Title>
                <Dialog.Description className="storefront-product-modal-description">
                  Personalize cada item do combo. Os adicionais escolhidos entram no total abaixo.
                </Dialog.Description>
                <p className="text-tinta mt-3 text-xl font-bold">
                  A partir de {formatCurrency(offerStartingPrice(offer))}
                </p>
              </div>
            </div>
            <div ref={optionsRef} className="storefront-product-modal-options space-y-6">
              {chosen.map((slot) => (
                <section
                  key={slot.key}
                  className="storefront-combo-component"
                  aria-label={`${slot.group.name}, item ${slot.unitIndex + 1} de ${slot.group.quantity}`}
                >
                  <h3 className="text-tinta font-bold">
                    {slot.group.name}
                    {slot.group.quantity > 1
                      ? ` · item ${slot.unitIndex + 1} de ${slot.group.quantity}`
                      : ''}
                  </h3>
                  {offer.kind === 'FLEXIBLE_COMBO' && (
                    <div
                      className="mt-3 grid gap-2"
                      role="radiogroup"
                      aria-label={`${slot.group.name}, item ${slot.unitIndex + 1}`}
                    >
                      {slot.group.choices.map((candidate) => (
                        <label key={candidate.choiceId} className="storefront-combo-choice">
                          <input
                            type="radio"
                            name={`choice-${slot.key}`}
                            checked={slot.choice?.choiceId === candidate.choiceId}
                            onChange={() => changeChoice(slot.key, candidate.choiceId)}
                            className="h-4 w-4"
                          />
                          <span className="text-tinta min-w-0 flex-1 text-base font-medium break-words">
                            {candidate.product.name}
                          </span>
                          {candidate.priceDelta > 0 && (
                            <span className="text-text-muted text-sm">
                              + {formatCurrency(candidate.priceDelta)}
                            </span>
                          )}
                        </label>
                      ))}
                    </div>
                  )}
                  {!slot.choice && (
                    <p role="alert">
                      Este item não está disponível. Feche o combo e tente novamente.
                    </p>
                  )}
                  {slot.choice?.product.optionGroups.map((group) => (
                    <OptionGroupSelector
                      key={group.id}
                      group={group}
                      selected={selected.get(slot.key)?.get(group.id) ?? []}
                      onChange={(options) => updateOptions(slot.key, group.id, options)}
                      showMissing={showMissing}
                    />
                  ))}
                  {slot.choice?.product.allowNotes && (
                    <div className="storefront-product-modal-notes mt-4">
                      <label htmlFor={`combo-note-${slot.key}`}>
                        Observação para {slot.choice.product.name}
                        {slot.group.quantity > 1 ? ` · item ${slot.unitIndex + 1}` : ''}
                      </label>
                      <Textarea
                        id={`combo-note-${slot.key}`}
                        rows={2}
                        maxLength={500}
                        className="storefront-product-modal-textarea"
                        value={notes.get(slot.key) ?? ''}
                        onChange={(event) =>
                          setNotes((current) => new Map(current).set(slot.key, event.target.value))
                        }
                      />
                    </div>
                  )}
                </section>
              ))}
            </div>
          </div>
          <div className="storefront-product-modal-footer">
            {storeOpen === false && (
              <p className="storefront-product-modal-message">A loja está fechada agora.</p>
            )}
            {missingRequired && !newLook && (
              <p className="storefront-product-modal-message">
                Selecione os complementos obrigatórios para continuar.
              </p>
            )}
            {quantity > 1 && (
              <p className="storefront-product-modal-message">
                As {quantity} unidades repetem esta composição. Para escolhas diferentes, adicione
                outro combo.
              </p>
            )}
            <div className="storefront-product-modal-purchase">
              <div
                className="storefront-product-quantity"
                role="group"
                aria-label="Quantidade de combos"
              >
                <button
                  type="button"
                  onClick={() => setQuantity((value) => Math.max(1, value - 1))}
                  disabled={quantity <= 1}
                  aria-label="Diminuir quantidade"
                >
                  <Minus aria-hidden="true" />
                </button>
                <output aria-live="polite" aria-label="Quantidade">
                  {quantity}
                </output>
                <button
                  type="button"
                  onClick={() =>
                    setQuantity((value) =>
                      Math.min(offer.maxApplicationsPerOrder ?? MAX_CART_ITEM_QUANTITY, value + 1),
                    )
                  }
                  disabled={quantity >= (offer.maxApplicationsPerOrder ?? MAX_CART_ITEM_QUANTITY)}
                  aria-label="Aumentar quantidade"
                >
                  <Plus aria-hidden="true" />
                </button>
              </div>
              <Button
                type="button"
                onClick={saveCombo}
                disabled={!storeOpen || (newLook ? missingProduct : missingRequired)}
                className="storefront-product-modal-cta"
              >
                {cartItem ? 'Atualizar' : 'Adicionar'} · {formatCurrency(unitPrice * quantity)}
              </Button>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
