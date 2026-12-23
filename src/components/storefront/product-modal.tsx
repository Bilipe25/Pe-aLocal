'use client';

import * as Dialog from '@radix-ui/react-dialog';
import { ProductTags } from '@/components/storefront/product-tags';
import { Heart, Minus, Plus, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';

import { ProductImage } from '@/components/storefront/product-image';
import { storefrontToastPosition } from '@/components/storefront/storefront-toast-position';
import { isFlavorPricing, priceGroupedSelections } from '@/domain/catalog/option-pricing';
import {
  applySelectedPizzaSize,
  isSizeGroup,
  minimumRequiredOptionsCharge,
} from '@/domain/catalog/pizza-sizes';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { useFavoriteFeedback } from '@/hooks/use-favorite-feedback';
import { formatCurrency } from '@/lib/utils';
import {
  MAX_CART_ITEM_QUANTITY,
  useCartStore,
  type CartItem,
  type SelectedOption,
} from '@/stores/cart-store';
import type {
  PublicStorefrontProductDetailDto,
  PublicStorefrontProductSummaryDto,
} from '@/types/storefront';

import { OptionGroupSelector } from './option-group-selector';
import { revealOptionGroup } from './reveal-option-group';
import { useStorefrontNewLook } from './storefront-look-context';
import { useStorefrontCanSchedule } from './storefront-scheduling-context';

interface ProductModalProps {
  product: PublicStorefrontProductSummaryDto;
  detail: PublicStorefrontProductDetailDto | null;
  detailStatus: 'loading' | 'success' | 'error';
  detailError?: string;
  onRetry: () => void;
  onClose: () => void;
  onAdded?: (productId: string) => void;
  /** `null` enquanto o horário da loja ainda está sendo verificado no navegador. */
  storeOpen: boolean | null;
  isFavorite?: boolean;
  onFavoriteToggle?: () => void;
  cartItem?: CartItem;
  promotionalPrice?: number | null;
  /** `false` quando a própria tela já mostra que o item entrou na sacola. */
  showAddedToast?: boolean;
}

export function ProductModal({
  product,
  detail,
  detailStatus,
  detailError,
  onRetry,
  onClose,
  onAdded,
  storeOpen,
  isFavorite = false,
  onFavoriteToggle,
  cartItem,
  promotionalPrice,
  showAddedToast = true,
}: ProductModalProps) {
  const addItem = useCartStore((state) => state.addItem);
  const updateItem = useCartStore((state) => state.updateItem);
  const removeQuantity = useCartStore((state) => state.removeQuantity);
  const [quantity, setQuantity] = useState(cartItem?.quantity ?? 1);
  const [notes, setNotes] = useState(cartItem?.notes ?? '');
  const [selectedOptions, setSelectedOptions] = useState<Map<string, SelectedOption[]>>(new Map());
  const restoredCartOptionsRef = useRef(false);
  const newLook = useStorefrontNewLook();
  const scrollRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  /** Visual novo: o título saiu da tela e a barra compacta assume o lugar dele. */
  const [titleHidden, setTitleHidden] = useState(false);
  /** Tentou adicionar com escolha faltando: marca os grupos até serem respondidos. */
  const [showMissing, setShowMissing] = useState(false);
  const resolvedProduct = detail ?? product;
  const storedGroups = useMemo(() => detail?.optionGroups ?? [], [detail]);
  const selectedIdList = [...selectedOptions.values()].flat().map((option) => option.id);
  const selectedIdKey = selectedIdList.join(',');
  // Pizza com tamanhos: o tamanho escolhido define o preço e o limite dos sabores.
  // O tamanho aparece antes dos sabores, qualquer que seja a ordem do cadastro.
  const optionGroups = useMemo(() => {
    const sized = applySelectedPizzaSize(storedGroups, selectedIdKey.split(','));
    return [...sized.filter(isSizeGroup), ...sized.filter((group) => !isSizeGroup(group))];
  }, [storedGroups, selectedIdKey]);
  const hasSizes = optionGroups.some(isSizeGroup);
  const sizeChosen = optionGroups.some(
    (group) => isSizeGroup(group) && (selectedOptions.get(group.id) ?? []).length > 0,
  );
  // Opções marcadas com o preço do tamanho atual (o cliente pode trocar de tamanho).
  const pricedSelections = useMemo(() => {
    const chosen = new Set(selectedIdKey.split(','));
    return new Map(
      optionGroups.map((group) => [
        group.id,
        group.options
          .filter((option) => chosen.has(option.id))
          .map((option) => ({ id: option.id, name: option.name, price: option.price })),
      ]),
    );
  }, [optionGroups, selectedIdKey]);
  const detailsReady = detailStatus === 'success' && detail !== null;
  const productUnavailable = Boolean(detail?.isSoldOut);
  const canSchedule = useStorefrontCanSchedule();
  // Loja fechada pelo horário, mas aceitando agendamento: o item vai para a sacola
  // e o cliente escolhe o horário no checkout.
  const schedulingOrder = storeOpen === false && canSchedule;
  const orderingEnabled = storeOpen === true || schedulingOrder;

  useEffect(() => {
    if (!cartItem || !detail || restoredCartOptionsRef.current) return;
    const selectedIds = new Set(cartItem.selectedOptions.map((option) => option.id));
    const restored = new Map<string, SelectedOption[]>();
    for (const group of detail.optionGroups) {
      const options = group.options.filter((option) => selectedIds.has(option.id));
      if (options.length > 0) restored.set(group.id, options);
    }
    restoredCartOptionsRef.current = true;
    setSelectedOptions(restored);
  }, [cartItem, detail]);

  useEffect(() => {
    const title = titleRef.current;
    if (!newLook || !title || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry) return;
        const top = entry.rootBounds?.top ?? 0;
        setTitleHidden(!entry.isIntersecting && entry.boundingClientRect.top < top);
      },
      // A barra compacta ocupa 3,5rem no topo.
      { root: scrollRef.current, rootMargin: '-56px 0px 0px 0px' },
    );
    observer.observe(title);
    return () => observer.disconnect();
  }, [newLook]);

  const handleOptionChange = useCallback(
    (groupId: string, options: SelectedOption[]) => {
      setSelectedOptions((previous) => {
        const next = new Map(previous);
        next.set(
          groupId,
          options.map((option) => ({ id: option.id, name: option.name, price: option.price })),
        );
        // Trocou para um tamanho menor: mantém só os sabores que cabem.
        const changedGroup = storedGroups.find((group) => group.id === groupId);
        if (changedGroup && isSizeGroup(changedGroup)) {
          const ids = [...next.values()].flat().map((option) => option.id);
          for (const group of applySelectedPizzaSize(storedGroups, ids)) {
            const current = next.get(group.id) ?? [];
            if (current.length > group.maxSelections) {
              next.set(group.id, current.slice(0, group.maxSelections));
            }
          }
        }
        return next;
      });
    },
    [storedGroups],
  );

  // Preço efetivo de cada opção: sabores entram pela média ou pelo maior preço.
  const allSelectedOptions = priceGroupedSelections(optionGroups, pricedSelections);
  const optionsPrice = allSelectedOptions.reduce((sum, option) => sum + option.price, 0);
  const effectiveBasePrice = promotionalPrice ?? resolvedProduct.basePrice;
  const unitPrice = effectiveBasePrice + optionsPrice;
  const totalPrice = unitPrice * quantity;
  const hasProductImage = Boolean(resolvedProduct.imageAssetId || resolvedProduct.imageUrl);
  // "A partir de" só quando alguma opção pode aumentar o preço.
  const priceCanIncrease = storedGroups.some((group) =>
    group.options.some(
      (option) => option.price > 0 || option.sizePrices?.some((entry) => entry.price > 0),
    ),
  );
  // Na pizza o preço está nas opções: o topo parte do tamanho e sabores mais baratos.
  const startingPrice = resolvedProduct.basePrice + minimumRequiredOptionsCharge(storedGroups);
  const favoriteFeedback = useFavoriteFeedback(isFavorite);

  const incompleteRequiredGroups = optionGroups.filter(
    (group) =>
      group.isRequired && (selectedOptions.get(group.id) ?? []).length < group.minSelections,
  );
  const missingRequired = incompleteRequiredGroups.length > 0;
  // Na pizza, o botão diz quantos sabores faltam em vez de um preço zerado.
  const flavorGroup = incompleteRequiredGroups.find((group) =>
    isFlavorPricing(group.pricingMode ?? 'SUM'),
  );
  const chosenFlavors = flavorGroup ? (selectedOptions.get(flavorGroup.id) ?? []).length : 0;
  const missingFlavors = flavorGroup ? Math.max(1, flavorGroup.minSelections) - chosenFlavors : 0;
  const sizeMissing = incompleteRequiredGroups.some(isSizeGroup);
  const missingFlavorsLabel = sizeMissing
    ? 'Escolha o tamanho'
    : flavorGroup
      ? `Escolha ${chosenFlavors > 0 ? 'mais ' : ''}${missingFlavors} ${missingFlavors === 1 ? 'sabor' : 'sabores'}`
      : null;
  const incompleteRequiredGroupNames = incompleteRequiredGroups
    .map((group) => group.title)
    .join(', ');
  const portalContainer =
    typeof document === 'undefined'
      ? undefined
      : (document.querySelector<HTMLElement>('.storefront-theme') ?? undefined);

  /** Leva a tela e o foco ao primeiro grupo obrigatório sem resposta. */
  function revealFirstMissingGroup() {
    setShowMissing(true);
    revealOptionGroup(scrollRef.current, incompleteRequiredGroups[0]?.id);
  }

  function handleAdd() {
    if (!detailsReady || productUnavailable) {
      return;
    }
    if (missingRequired) {
      revealFirstMissingGroup();
      return;
    }

    const nextItem = {
      productId: resolvedProduct.id,
      productName: resolvedProduct.name,
      basePrice: resolvedProduct.basePrice,
      quantity,
      notes: detail?.allowNotes ? notes : '',
      selectedOptions: allSelectedOptions,
      unitPrice,
      imageUrl: resolvedProduct.imageUrl,
      imageAssetId: resolvedProduct.imageAssetId,
      imageAlt: resolvedProduct.name,
    };

    if (cartItem) {
      const updateResult = updateItem(cartItem.id, nextItem);
      if (updateResult.status === 'not-found') {
        toast.error('Este item não está mais na sacola', {
          description: 'A sacola pode ter sido atualizada em outra aba.',
        });
        onClose();
        return;
      }
      if (updateResult.status === 'quantity-limit') {
        toast.error('Limite de 99 unidades atingido', {
          description: 'Reduza a quantidade da configuração equivalente antes de salvar.',
        });
        return;
      }
      toast.success(updateResult.merged ? 'Itens equivalentes agrupados' : 'Item atualizado', {
        description: `${quantity} ${
          quantity === 1 ? 'unidade configurada' : 'unidades configuradas'
        } de ${resolvedProduct.name}.`,
      });
      onClose();
      return;
    }

    const result = addItem(nextItem);
    if (result.quantityAdded === 0) {
      toast.error('Limite de 99 unidades atingido', {
        description: 'Reduza a quantidade na sacola antes de adicionar mais deste item.',
      });
      return;
    }
    if (showAddedToast) {
      toast.success('Adicionado à sacola', {
        position: storefrontToastPosition(),
        description: `${result.quantityAdded} ${
          result.quantityAdded === 1 ? 'unidade' : 'unidades'
        } de ${resolvedProduct.name}.`,
        action: {
          label: 'Desfazer',
          onClick: () => removeQuantity(result.itemId, result.quantityAdded),
        },
        duration: 6000,
      });
    }
    onAdded?.(resolvedProduct.id);
    onClose();
  }

  const closeAction = (
    <Dialog.Close
      aria-label={`Fechar detalhes de ${resolvedProduct.name}`}
      className="storefront-product-modal-close"
    >
      <X aria-hidden="true" />
    </Dialog.Close>
  );
  const modalActions = (
    <div
      className={`storefront-product-modal-actions ${hasProductImage && !titleHidden ? 'is-over-media' : ''}`}
    >
      {/* No visual novo o fechar fica à esquerda; a ordem do teclado acompanha. */}
      {newLook && closeAction}
      {onFavoriteToggle && (
        <button
          type="button"
          onClick={() => {
            favoriteFeedback.trigger();
            onFavoriteToggle();
          }}
          aria-label={
            isFavorite
              ? `Remover ${resolvedProduct.name} dos favoritos`
              : `Favoritar ${resolvedProduct.name}`
          }
          aria-pressed={isFavorite}
          data-favorite={isFavorite ? 'true' : 'false'}
          className={`storefront-product-modal-favorite ${isFavorite ? 'is-active' : ''} ${favoriteFeedback.isPulsing ? 'is-pulsing' : ''}`}
        >
          <Heart aria-hidden="true" />
          <span className="sr-only">{isFavorite ? 'Favorito' : 'Favoritar'}</span>
        </button>
      )}
      {!newLook && closeAction}
    </div>
  );

  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal container={portalContainer}>
        <Dialog.Overlay className="storefront-product-modal-overlay" />
        <Dialog.Content className="storefront-product-modal">
          {newLook && titleHidden && (
            <div className="storefront-product-modal-bar" aria-hidden="true">
              <strong>{resolvedProduct.name}</strong>
              <span>
                {promotionalPrice == null && priceCanIncrease ? 'a partir de ' : ''}
                {formatCurrency(promotionalPrice ?? startingPrice)}
              </span>
            </div>
          )}
          {modalActions}
          <div ref={scrollRef} className="storefront-product-modal-scroll">
            {hasProductImage && (
              <div className="storefront-product-modal-media">
                <ProductImage
                  name={resolvedProduct.name}
                  imageUrl={resolvedProduct.imageUrl}
                  imageAssetId={resolvedProduct.imageAssetId}
                  previewImageUrl={product.imageAssetId ? product.imageUrl : null}
                  sizes="(max-width: 639px) 100vw, 32rem"
                  width={768}
                  loading="eager"
                  priority
                />
              </div>
            )}

            <div
              className={`storefront-product-modal-header ${hasProductImage ? 'has-media' : ''}`}
            >
              <div className="storefront-product-modal-heading">
                <Dialog.Title ref={titleRef} className="storefront-product-modal-title">
                  {resolvedProduct.name}
                </Dialog.Title>
                {resolvedProduct.description ? (
                  <Dialog.Description className="storefront-product-modal-description">
                    {resolvedProduct.description}
                  </Dialog.Description>
                ) : (
                  <Dialog.Description className="sr-only">
                    {cartItem
                      ? 'Revise as opções, a observação e a quantidade deste item.'
                      : 'Configure as opções e a quantidade antes de adicionar o produto à sacola.'}
                  </Dialog.Description>
                )}
                <ProductTags
                  tags={resolvedProduct.tags}
                  servesPeople={resolvedProduct.servesPeople}
                  className="mt-2"
                />
                <p className="storefront-product-modal-price">
                  {promotionalPrice != null ? (
                    <span>Preço promocional</span>
                  ) : priceCanIncrease ? (
                    <span>A partir de</span>
                  ) : null}
                  {promotionalPrice != null ? (
                    <>
                      <s className="text-text-muted mr-2 text-sm">
                        <span className="sr-only">Preço anterior: </span>
                        {formatCurrency(resolvedProduct.basePrice)}
                      </s>
                      {formatCurrency(promotionalPrice)}
                    </>
                  ) : (
                    formatCurrency(startingPrice)
                  )}
                </p>
              </div>
            </div>

            {detailStatus === 'loading' && (
              <div
                id="product-details-loading"
                className="storefront-product-modal-load-state"
                role="status"
                aria-live="polite"
                aria-busy="true"
              >
                <span className="sr-only">Preparando adicionais e opções do produto.</span>
                {[0, 1].map((groupIndex) => (
                  <div
                    key={groupIndex}
                    className="storefront-product-modal-skeleton-group"
                    aria-hidden="true"
                  >
                    <span className="storefront-skeleton-block storefront-skeleton-line is-title" />
                    {[0, 1, 2].map((optionIndex) => (
                      <span key={optionIndex} className="storefront-product-modal-skeleton-choice">
                        <span className="storefront-skeleton-block storefront-skeleton-circle" />
                        <span className="storefront-skeleton-block storefront-skeleton-line" />
                      </span>
                    ))}
                  </div>
                ))}
              </div>
            )}

            {detailStatus === 'error' && (
              <div
                id="product-details-error"
                className="storefront-product-modal-load-error"
                role="alert"
              >
                <p>
                  {detailError ??
                    'Não foi possível carregar os adicionais deste produto. Tente novamente.'}
                </p>
                <Button type="button" variant="outline" onClick={onRetry}>
                  Tentar novamente
                </Button>
              </div>
            )}

            {detailsReady && optionGroups.length > 0 && (
              <div className="storefront-product-modal-options">
                {optionGroups.map((group) => (
                  <OptionGroupSelector
                    key={group.id}
                    group={group}
                    selected={pricedSelections.get(group.id) ?? []}
                    onChange={(options) => handleOptionChange(group.id, options)}
                    pricesPending={hasSizes && !sizeChosen}
                    showMissing={showMissing}
                  />
                ))}
              </div>
            )}

            {detailsReady && detail?.allowNotes && (
              <div className="storefront-product-modal-notes">
                <label htmlFor="product-notes">Alguma observação?</label>
                <Textarea
                  id="product-notes"
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  placeholder={
                    newLook ? 'Ex.: sem cebola, molho à parte' : 'Ex: Sem cebola, molho à parte...'
                  }
                  rows={2}
                  aria-describedby={newLook ? 'product-notes-help' : undefined}
                  className="storefront-product-modal-textarea"
                />
                {newLook && <p id="product-notes-help">A loja vê isso junto com o pedido.</p>}
              </div>
            )}
          </div>

          <div className="storefront-product-modal-footer">
            {schedulingOrder && (
              <p
                id="store-scheduling-product-message"
                role="status"
                className="storefront-product-modal-message"
              >
                A loja está fechada agora. Agende o pedido e escolha o horário no checkout.
              </p>
            )}
            {storeOpen === false && !schedulingOrder && (
              <p
                id="store-closed-product-message"
                role="status"
                className="storefront-product-modal-message"
              >
                A loja está fechada agora. Consulte o produto e volte quando os pedidos reabrirem.
              </p>
            )}
            {orderingEnabled && detailsReady && productUnavailable && (
              <p
                id="product-sold-out-message"
                role="status"
                className="storefront-product-modal-message"
              >
                Este produto está esgotado no momento.
              </p>
            )}
            {!newLook &&
              orderingEnabled &&
              detailsReady &&
              !productUnavailable &&
              missingRequired && (
                <p
                  id="required-options-message"
                  role="status"
                  className="storefront-product-modal-message"
                >
                  Escolha as opções obrigatórias em: {incompleteRequiredGroupNames}.
                </p>
              )}
            {quantity >= MAX_CART_ITEM_QUANTITY && (
              <p
                id="product-quantity-limit"
                role="status"
                className="storefront-product-modal-message"
              >
                Limite de {MAX_CART_ITEM_QUANTITY} unidades por item atingido.
              </p>
            )}
            <div className="storefront-product-modal-purchase">
              <div className="storefront-product-quantity" aria-label="Quantidade do produto">
                <button
                  type="button"
                  aria-label="Diminuir quantidade"
                  onClick={() => setQuantity((current) => Math.max(1, current - 1))}
                  disabled={quantity <= 1}
                >
                  <Minus aria-hidden="true" />
                </button>
                <output aria-live="polite">{quantity}</output>
                <button
                  type="button"
                  aria-label="Aumentar quantidade"
                  aria-describedby={
                    quantity >= MAX_CART_ITEM_QUANTITY ? 'product-quantity-limit' : undefined
                  }
                  onClick={() =>
                    setQuantity((current) => Math.min(MAX_CART_ITEM_QUANTITY, current + 1))
                  }
                  disabled={quantity >= MAX_CART_ITEM_QUANTITY}
                >
                  <Plus aria-hidden="true" />
                </button>
              </div>

              <Button
                onClick={handleAdd}
                disabled={
                  !orderingEnabled ||
                  !detailsReady ||
                  productUnavailable ||
                  // No visual novo o botão fica ativo e mostra o que falta escolher.
                  (missingRequired && !newLook)
                }
                aria-describedby={
                  storeOpen === false && !schedulingOrder
                    ? 'store-closed-product-message'
                    : detailStatus === 'loading'
                      ? 'product-details-loading'
                      : detailStatus === 'error'
                        ? 'product-details-error'
                        : productUnavailable
                          ? 'product-sold-out-message'
                          : missingRequired && !newLook
                            ? 'required-options-message'
                            : undefined
                }
                className="storefront-primary-action storefront-product-modal-cta"
              >
                {storeOpen === null
                  ? 'Verificando horário…'
                  : !orderingEnabled
                    ? 'Loja fechada'
                    : detailStatus === 'loading'
                      ? 'Preparando opções…'
                      : detailStatus === 'error'
                        ? 'Detalhes indisponíveis'
                        : productUnavailable
                          ? 'Produto esgotado'
                          : missingFlavorsLabel
                            ? missingFlavorsLabel
                            : cartItem
                              ? `Salvar alterações · ${formatCurrency(totalPrice)}`
                              : schedulingOrder
                                ? `Agendar pedido · ${formatCurrency(totalPrice)}`
                                : `Adicionar · ${formatCurrency(totalPrice)}`}
              </Button>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
