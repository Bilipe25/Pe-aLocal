'use client';

import { useMemo, useRef, useState } from 'react';
import { useNavigationTransition } from '@/lib/navigation/use-navigation-transition';
import { Minus, Plus } from 'lucide-react';
import { toast } from 'sonner';

import { FormMessage } from '@/components/shared/form-message';
import { FormSubmitButton } from '@/components/shared/form-submit-button';
import { PriceInput } from '@/components/shared/price-input';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { AiWritingAssist } from '@/features/ai/components/ai-writing-assist';
import { createCanonicalOfferAction, updateCanonicalOfferAction } from '@/features/offers/actions';
import type { CanonicalOfferEditorData } from '@/domain/offers/editor';
import { OfferScheduleFields } from '@/features/offers/components/offer-schedule-fields';
import { OfferImageField } from '@/features/offers/components/offer-image-field';
import { formatCurrency } from '@/lib/utils';
import type { z } from 'zod';
import { canonicalOfferKindSchema } from '@/schemas/offers';

type CanonicalKind = z.infer<typeof canonicalOfferKindSchema>;

export interface OfferEditorProduct {
  id: string;
  name: string;
  basePrice: number;
  isAvailable: boolean;
  isSoldOut: boolean;
  categoryName: string;
}

const KIND_OPTIONS: Array<{ value: CanonicalKind; label: string }> = [
  { value: 'COMBO_FIXED', label: 'Combo com produtos definidos' },
  { value: 'COMBO_FLEXIBLE', label: 'Montar um combo com escolhas' },
  { value: 'PRODUCT_FIXED_PRICE', label: 'Reduzir o preço de um produto' },
  { value: 'QUANTITY_FIXED_PRICE', label: 'Leve uma quantidade por preço fixo' },
  { value: 'BOGO', label: 'Compre e ganhe' },
  { value: 'CART_FIXED_DISCOUNT', label: 'Dar desconto no carrinho' },
  { value: 'FREE_DELIVERY', label: 'Oferecer entrega grátis' },
];

interface FlexibleChoiceDraft {
  key: string;
  productId: string;
  priceDelta: number;
}

interface FlexibleGroupDraft {
  key: string;
  name: string;
  quantity: number;
  choices: FlexibleChoiceDraft[];
}

function newChoice(): FlexibleChoiceDraft {
  return { key: crypto.randomUUID(), productId: '', priceDelta: 0 };
}

function newGroup(position: number): FlexibleGroupDraft {
  return {
    key: crypto.randomUUID(),
    name:
      position === 0
        ? 'Escolha o principal'
        : position === 1
          ? 'Escolha a bebida'
          : `Escolha ${position + 1}`,
    quantity: 1,
    choices: [newChoice()],
  };
}

export function CanonicalOfferForm({
  products,
  initialKind = 'PRODUCT_FIXED_PRICE',
  offer,
  initialProductIds = [],
}: {
  products: OfferEditorProduct[];
  initialKind?: CanonicalKind;
  offer?: CanonicalOfferEditorData;
  initialProductIds?: string[];
}) {
  const { navigate, isNavigating } = useNavigationTransition();
  const [kind, setKind] = useState<CanonicalKind>(offer?.kind ?? initialKind);
  const [error, setError] = useState<string | null>(null);
  const [fixedPrice, setFixedPrice] = useState(offer?.fixedPrice ?? 0);
  const [groups, setGroups] = useState<FlexibleGroupDraft[]>(
    () =>
      offer?.groups?.map((group) => ({
        ...group,
        key: crypto.randomUUID(),
        choices: group.choices.map((choice) => ({ ...choice, key: crypto.randomUUID() })),
      })) ??
      (initialProductIds.length >= 2
        ? initialProductIds.map((productId, index) => ({
            ...newGroup(index),
            name:
              products.find((p) => p.id === productId)?.name.slice(0, 80) ?? `Item ${index + 1}`,
            choices: [{ ...newChoice(), productId }],
          }))
        : [newGroup(0), newGroup(1)]),
  );
  const [review, setReview] = useState<FormData | null>(null);
  const [saving, setSaving] = useState(false);
  const [imageAssetId, setImageAssetId] = useState(offer?.imageAssetId ?? null);
  const [uploading, setUploading] = useState(false);
  const savingRef = useRef(false);
  // Continua "Salvando…" até a lista de ofertas aparecer.
  const busy = saving || isNavigating;
  const byId = useMemo(() => new Map(products.map((product) => [product.id, product])), [products]);
  const productOffer = ['PRODUCT_FIXED_PRICE', 'QUANTITY_FIXED_PRICE', 'BOGO'].includes(kind);
  const flexibleCombo = kind === 'COMBO_FLEXIBLE' || kind === 'COMBO_FIXED';
  const minimumNetRegularPrice =
    flexibleCombo &&
    groups.every((group) => group.choices.some((choice) => byId.has(choice.productId)))
      ? groups.reduce((total, group) => {
          const minimum = Math.min(
            ...group.choices
              .filter((choice) => byId.has(choice.productId))
              .map((choice) => byId.get(choice.productId)!.basePrice - choice.priceDelta),
          );
          return total + minimum * group.quantity;
        }, 0)
      : 0;

  function updateGroup(key: string, patch: Partial<Omit<FlexibleGroupDraft, 'choices'>>) {
    setGroups((current) =>
      current.map((group) => (group.key === key ? { ...group, ...patch } : group)),
    );
  }

  function updateChoice(groupKey: string, choiceKey: string, patch: Partial<FlexibleChoiceDraft>) {
    setGroups((current) =>
      current.map((group) =>
        group.key === groupKey
          ? {
              ...group,
              choices: group.choices.map((choice) =>
                choice.key === choiceKey ? { ...choice, ...patch } : choice,
              ),
            }
          : group,
      ),
    );
  }

  async function submit(formData: FormData) {
    if (uploading || savingRef.current) return;
    setError(null);
    if (flexibleCombo) {
      formData.set(
        'groups',
        JSON.stringify(
          groups.map((group) => ({
            name: group.name,
            quantity: group.quantity,
            choices: group.choices.map((choice) => ({
              productId: choice.productId,
              priceDelta: choice.priceDelta / 100,
            })),
          })),
        ),
      );
    }
    setReview(formData);
    requestAnimationFrame(() => document.getElementById('offer-review')?.focus());
  }

  async function saveReviewed() {
    if (!review || uploading || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setError(null);
    try {
      const result = offer
        ? await updateCanonicalOfferAction(offer.id, offer.version, review)
        : await createCanonicalOfferAction(review);
      if (!result.success) {
        setError(result.error.message);
        toast.error(result.error.message);
        return;
      }
      toast.success(offer ? 'Oferta atualizada.' : 'Oferta salva.');
      navigate('/dashboard/offers', { refresh: true });
    } catch {
      setError('Não foi possível salvar. Seus dados foram mantidos; tente novamente.');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void submit(new FormData(event.currentTarget));
      }}
      onChangeCapture={() => setReview(null)}
      className="space-y-7"
    >
      <FormMessage message={error} />
      <section className="border-border bg-surface space-y-6 rounded-xl border p-4 sm:p-6">
        <div className="grid gap-5 md:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="offer-kind">Objetivo da oferta</Label>
            <select
              id="offer-kind"
              name="kind"
              value={kind}
              disabled={Boolean(offer) || busy}
              onChange={(event) => {
                const next = event.target.value as CanonicalKind;
                setKind(next);
                if (next === 'COMBO_FIXED')
                  setGroups((current) =>
                    current.map((g) => ({ ...g, choices: [{ ...g.choices[0], priceDelta: 0 }] })),
                  );
              }}
              className="border-border bg-surface text-text-primary focus-visible:ring-brand-500 h-11 w-full rounded-lg border px-3 text-base focus-visible:ring-2 focus-visible:outline-none"
            >
              {KIND_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            {offer && (
              <>
                <input type="hidden" name="kind" value={offer.kind} />
                <p className="text-text-secondary text-sm">
                  O tipo não pode ser alterado; crie outra oferta para mudar a estratégia.
                </p>
              </>
            )}
          </div>
          <div className="space-y-2">
            <Label htmlFor="offer-name">Nome para a equipe e para o cliente</Label>
            <Input
              id="offer-name"
              name="name"
              defaultValue={offer?.name}
              required
              maxLength={120}
              placeholder="Ex.: Terça em dobro"
            />
          </div>
        </div>
        <div className="space-y-2">
          <Label htmlFor="offer-description">Descrição opcional</Label>
          <Textarea
            id="offer-description"
            name="description"
            maxLength={500}
            rows={3}
            defaultValue={offer?.description ?? ''}
          />
          <AiWritingAssist
            kind="OFFER_DESCRIPTION"
            targetId="offer-description"
            nameId="offer-name"
            extraIds={['offer-kind', 'offer-product']}
          />
        </div>

        {productOffer && (
          <div className="space-y-2">
            <Label htmlFor="offer-product">Produto</Label>
            <select
              id="offer-product"
              name="productId"
              defaultValue={
                offer?.productId ?? (initialProductIds.length === 1 ? initialProductIds[0] : '')
              }
              required
              className="border-border bg-surface text-text-primary focus-visible:ring-brand-500 h-11 w-full rounded-lg border px-3 text-base focus-visible:ring-2 focus-visible:outline-none"
            >
              <option value="">Selecione um produto</option>
              {products.map((product) => (
                <option key={product.id} value={product.id}>
                  {product.name}
                </option>
              ))}
            </select>
          </div>
        )}

        {flexibleCombo && (
          <section
            className="border-border space-y-4 rounded-xl border p-4"
            aria-labelledby="flexible-groups-title"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 id="flexible-groups-title" className="text-text-primary font-semibold">
                  Escolhas do combo
                </h2>
                <p className="text-text-secondary mt-1 text-sm">
                  Cada grupo pede uma escolha. O adicional é somado ao preço-base do combo.
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                disabled={groups.length >= 20}
                onClick={() => setGroups((current) => [...current, newGroup(current.length)])}
              >
                <Plus aria-hidden="true" /> Adicionar grupo
              </Button>
            </div>
            <div className="space-y-4">
              {groups.map((group, groupIndex) => (
                <fieldset key={group.key} className="border-border space-y-4 rounded-xl border p-4">
                  <legend className="text-text-primary px-1 text-sm font-semibold">
                    Grupo {groupIndex + 1}
                  </legend>
                  <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_8rem_auto] sm:items-end">
                    <div className="space-y-2">
                      <Label htmlFor={`group-name-${group.key}`}>O que o cliente escolhe?</Label>
                      <Input
                        id={`group-name-${group.key}`}
                        value={group.name}
                        maxLength={80}
                        onChange={(event) => updateGroup(group.key, { name: event.target.value })}
                        placeholder="Ex.: Escolha a bebida"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor={`group-quantity-${group.key}`}>Quantidade</Label>
                      <Input
                        id={`group-quantity-${group.key}`}
                        type="number"
                        min={1}
                        max={99}
                        value={group.quantity}
                        onChange={(event) =>
                          updateGroup(group.key, {
                            quantity: Math.max(1, Number(event.target.value) || 1),
                          })
                        }
                      />
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      disabled={groups.length <= 2}
                      onClick={() =>
                        setGroups((current) =>
                          current.filter((candidate) => candidate.key !== group.key),
                        )
                      }
                      aria-label={`Remover grupo ${groupIndex + 1}`}
                    >
                      <Minus aria-hidden="true" />
                    </Button>
                  </div>
                  <div className="space-y-3">
                    {group.choices.map((choice, choiceIndex) => {
                      const selectedElsewhere = new Set(
                        group.choices
                          .filter((candidate) => candidate.key !== choice.key)
                          .map((candidate) => candidate.productId),
                      );
                      return (
                        <div
                          key={choice.key}
                          className="bg-surface-secondary grid gap-3 rounded-lg p-3 sm:grid-cols-[minmax(0,1fr)_10rem_auto] sm:items-end"
                        >
                          <div className="space-y-2">
                            <Label htmlFor={`choice-product-${choice.key}`}>
                              Opção {choiceIndex + 1}
                            </Label>
                            <select
                              id={`choice-product-${choice.key}`}
                              required
                              value={choice.productId}
                              onChange={(event) =>
                                updateChoice(group.key, choice.key, {
                                  productId: event.target.value,
                                })
                              }
                              className="border-border bg-surface text-text-primary focus-visible:ring-brand-500 h-11 w-full rounded-lg border px-3 text-base focus-visible:ring-2 focus-visible:outline-none"
                            >
                              <option value="">Selecione um produto</option>
                              {products.map((product) => (
                                <option
                                  key={product.id}
                                  value={product.id}
                                  disabled={selectedElsewhere.has(product.id)}
                                >
                                  {product.name} · {formatCurrency(product.basePrice)}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="space-y-2">
                            <Label htmlFor={`choice-delta-${choice.key}`}>Adicional</Label>
                            <PriceInput
                              id={`choice-delta-${choice.key}`}
                              name={`choiceDelta-${choice.key}`}
                              defaultPrice={choice.priceDelta / 100}
                              readOnly={kind === 'COMBO_FIXED'}
                              onChange={(event) =>
                                updateChoice(group.key, choice.key, {
                                  priceDelta: Math.max(
                                    0,
                                    Math.round((Number(event.target.value) || 0) * 100),
                                  ),
                                })
                              }
                            />
                          </div>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            disabled={group.choices.length <= 1}
                            onClick={() =>
                              setGroups((current) =>
                                current.map((candidate) =>
                                  candidate.key === group.key
                                    ? {
                                        ...candidate,
                                        choices: candidate.choices.filter(
                                          (item) => item.key !== choice.key,
                                        ),
                                      }
                                    : candidate,
                                ),
                              )
                            }
                            aria-label={`Remover opção ${choiceIndex + 1} do grupo ${groupIndex + 1}`}
                          >
                            <Minus aria-hidden="true" />
                          </Button>
                        </div>
                      );
                    })}
                    <Button
                      type="button"
                      variant="ghost"
                      disabled={kind === 'COMBO_FIXED' || group.choices.length >= 20}
                      onClick={() =>
                        setGroups((current) =>
                          current.map((candidate) =>
                            candidate.key === group.key
                              ? { ...candidate, choices: [...candidate.choices, newChoice()] }
                              : candidate,
                          ),
                        )
                      }
                    >
                      <Plus aria-hidden="true" /> Adicionar opção
                    </Button>
                  </div>
                </fieldset>
              ))}
            </div>
          </section>
        )}

        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {(flexibleCombo || kind === 'PRODUCT_FIXED_PRICE' || kind === 'QUANTITY_FIXED_PRICE') && (
            <div className="space-y-2">
              <Label htmlFor="offer-fixed-price">
                {flexibleCombo ? 'Preço-base do combo' : 'Preço promocional'}
              </Label>
              <PriceInput
                id="offer-fixed-price"
                name="fixedPrice"
                defaultPrice={(offer?.fixedPrice ?? 0) / 100}
                required
                onChange={(event) =>
                  setFixedPrice(Math.max(0, Math.round((Number(event.target.value) || 0) * 100)))
                }
              />
              {flexibleCombo && minimumNetRegularPrice > 0 && (
                <p className="text-text-secondary text-xs">
                  Economia mínima entre as escolhas:{' '}
                  {formatCurrency(Math.max(0, minimumNetRegularPrice - fixedPrice))}
                </p>
              )}
            </div>
          )}
          {kind === 'QUANTITY_FIXED_PRICE' && (
            <div className="space-y-2">
              <Label htmlFor="offer-required-quantity">Quantidade do grupo</Label>
              <Input
                id="offer-required-quantity"
                name="requiredQuantity"
                type="number"
                min={2}
                max={99}
                defaultValue={offer?.requiredQuantity ?? 3}
                required
              />
            </div>
          )}
          {kind === 'BOGO' && (
            <>
              <div className="space-y-2">
                <Label htmlFor="offer-buy-quantity">Quantidade comprada</Label>
                <Input
                  id="offer-buy-quantity"
                  name="buyQuantity"
                  type="number"
                  min={1}
                  max={99}
                  defaultValue={offer?.buyQuantity ?? 1}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="offer-get-quantity">Quantidade grátis</Label>
                <Input
                  id="offer-get-quantity"
                  name="getQuantity"
                  type="number"
                  min={1}
                  max={99}
                  defaultValue={offer?.getQuantity ?? 1}
                  required
                />
              </div>
            </>
          )}
          {kind === 'CART_FIXED_DISCOUNT' && (
            <div className="space-y-2">
              <Label htmlFor="offer-discount">Valor do desconto</Label>
              <PriceInput
                id="offer-discount"
                name="discountValue"
                defaultPrice={(offer?.discountValue ?? 0) / 100}
                required
              />
            </div>
          )}
          {(kind === 'CART_FIXED_DISCOUNT' || kind === 'FREE_DELIVERY') && (
            <div className="space-y-2">
              <Label htmlFor="offer-min-subtotal">Pedido mínimo</Label>
              <PriceInput
                id="offer-min-subtotal"
                name="minSubtotal"
                defaultPrice={(offer?.minSubtotal ?? 0) / 100}
              />
              <p className="text-text-secondary text-xs">Deixe R$ 0 para aplicar sem mínimo.</p>
            </div>
          )}
          {!['CART_FIXED_DISCOUNT', 'FREE_DELIVERY'].includes(kind) && (
            <div className="space-y-2">
              <Label htmlFor="offer-max-applications">Máximo por pedido</Label>
              <Input
                id="offer-max-applications"
                name="maxApplicationsPerOrder"
                type="number"
                min={1}
                max={99}
                defaultValue={offer?.maxApplicationsPerOrder ?? 99}
                required
              />
            </div>
          )}
          <div className="space-y-2">
            <Label htmlFor="offer-max-total-uses">Limite total de usos</Label>
            <Input
              id="offer-max-total-uses"
              name="maxTotalUses"
              defaultValue={offer?.maxTotalUses ?? ''}
              type="number"
              min={1}
              max={2147483647}
              placeholder="Sem limite"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="offer-max-personal">Pedidos por pessoa</Label>
            <Input
              id="offer-max-personal"
              name="maxUsesPerCustomer"
              type="number"
              min={1}
              max={2147483647}
              defaultValue={offer?.maxUsesPerCustomer ?? ''}
              placeholder="Sem limite"
            />
            <p className="text-text-secondary text-sm">
              Exige confirmação de acesso habilitada na loja. Telefone informado não comprova
              identidade.
            </p>
          </div>
        </div>

        <fieldset className="space-y-3">
          <legend className="text-text-primary text-sm font-medium">Modalidades</legend>
          {kind === 'FREE_DELIVERY' ? (
            <>
              <input type="hidden" name="modalities" value="DELIVERY" />
              <p className="text-text-secondary text-sm">Frete grátis vale somente para entrega.</p>
            </>
          ) : (
            <>
              <p className="text-text-secondary text-sm">
                Nenhuma seleção significa todas as modalidades.
              </p>
              <div className="flex flex-wrap gap-4">
                {[
                  ['DELIVERY', 'Entrega'],
                  ['PICKUP', 'Retirada'],
                  ['DINE_IN', 'Mesa'],
                ].map(([value, label]) => (
                  <label
                    key={value}
                    className="text-text-primary flex min-h-11 items-center gap-2 text-sm"
                  >
                    <input
                      type="checkbox"
                      name="modalities"
                      value={value}
                      defaultChecked={offer?.modalities.includes(value)}
                      className="h-4 w-4"
                    />
                    {label}
                  </label>
                ))}
              </div>
            </>
          )}
        </fieldset>
        <OfferScheduleFields prefix="canonical" initialValue={offer} />
      </section>

      <div className="border-border bg-surface flex min-h-16 items-center justify-between gap-4 rounded-xl border px-4">
        <div>
          <Label htmlFor="offer-active">Publicar ativa</Label>
          <p className="text-text-secondary mt-1 text-sm">
            A oferta respeitará agenda, modalidade e limites.
          </p>
        </div>
        <input type="hidden" name="isActive" value="false" />
        <Switch
          id="offer-active"
          name="isActive"
          value="true"
          defaultChecked={offer?.isActive ?? true}
        />
      </div>
      <div className="border-border bg-surface rounded-xl border p-4 sm:p-6">
        <OfferImageField
          value={imageAssetId}
          onBusy={(busy) => {
            setUploading(busy);
            setReview(null);
          }}
          onChange={(value) => {
            setImageAssetId(value);
            setReview(null);
          }}
        />
      </div>
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button
          type="button"
          variant="ghost"
          disabled={busy || uploading}
          onClick={() => navigate('/dashboard/offers')}
        >
          Cancelar
        </Button>
        <FormSubmitButton disabled={busy || uploading} pendingLabel="Preparando revisão…">
          Revisar oferta
        </FormSubmitButton>
      </div>
      {review && (
        <section
          id="offer-review"
          tabIndex={-1}
          aria-labelledby="offer-review-title"
          className="border-border bg-surface space-y-4 rounded-xl border p-4 sm:p-6"
        >
          <h2 id="offer-review-title" className="text-lg font-semibold">
            Confira antes de {offer ? 'salvar' : 'publicar'}
          </h2>
          <p className="text-text-secondary">
            Prévia das condições. O preço final considera adicionais e elegibilidade na sacola.
          </p>
          <h3 className="text-xl font-semibold break-words">{String(review.get('name') ?? '')}</h3>
          <p className="break-words">{String(review.get('description') ?? '')}</p>
          <dl className="grid gap-3 sm:grid-cols-2">
            {[
              ['Tipo', KIND_OPTIONS.find((option) => option.value === kind)?.label],
              [
                'Preço / desconto',
                review.get('fixedPrice') || review.get('discountValue')
                  ? formatCurrency(
                      Number(review.get('fixedPrice') || review.get('discountValue')) * 100,
                    )
                  : kind === 'FREE_DELIVERY'
                    ? 'Entrega grátis'
                    : `Compre ${review.get('buyQuantity')} e ganhe ${review.get('getQuantity')}`,
              ],
              ['Quantidade por grupo', review.get('requiredQuantity') || 'Conforme composição'],
              ['Pedido mínimo', formatCurrency(Number(review.get('minSubtotal') || 0) * 100)],
              ['Máximo por pedido', review.get('maxApplicationsPerOrder') || '1'],
              ['Limite total', review.get('maxTotalUses') || 'Sem limite'],
              ['Pedidos por pessoa', review.get('maxUsesPerCustomer') || 'Sem limite'],
              [
                'Dias da semana',
                review
                  .getAll('weekdays')
                  .map(
                    (day) =>
                      ({
                        MONDAY: 'Segunda',
                        TUESDAY: 'Terça',
                        WEDNESDAY: 'Quarta',
                        THURSDAY: 'Quinta',
                        FRIDAY: 'Sexta',
                        SATURDAY: 'Sábado',
                        SUNDAY: 'Domingo',
                      })[String(day)],
                  )
                  .join(', ') || 'Todos os dias',
              ],
              [
                'Horário local da loja',
                review.get('startTime') && review.get('endTimeExclusive')
                  ? `${review.get('startTime')} até ${review.get('endTimeExclusive')} (pode atravessar a meia-noite)`
                  : 'Dia inteiro',
              ],
              [
                'Imagem',
                review.get('imageAssetId')
                  ? 'Imagem própria selecionada'
                  : 'Foto do produto, quando disponível',
              ],
              [
                'Modalidades',
                review
                  .getAll('modalities')
                  .map(
                    (v) =>
                      ({ DELIVERY: 'Entrega', PICKUP: 'Retirada', DINE_IN: 'Mesa' })[String(v)],
                  )
                  .join(', ') || 'Todas',
              ],
              [
                'Datas',
                `${review.get('startsOn') || 'A partir de agora'} até ${review.get('endsOnInclusive') || 'sem data final'} (inclusive)`,
              ],
              [
                'Publicação',
                review.getAll('isActive').includes('true') ? 'Ativa conforme agenda' : 'Pausada',
              ],
            ].map(([label, value]) => (
              <div key={String(label)}>
                <dt className="text-text-secondary text-sm">{String(label)}</dt>
                <dd className="font-medium break-words">{String(value)}</dd>
              </div>
            ))}
          </dl>
          {flexibleCombo && (
            <ul>
              {groups.map((group) => (
                <li key={group.key}>
                  {group.quantity}× {group.name}:{' '}
                  {group.choices
                    .map((c) => byId.get(c.productId)?.name ?? 'Produto não selecionado')
                    .join(' ou ')}
                </li>
              ))}
            </ul>
          )}
          <Button type="button" disabled={busy || uploading} onClick={saveReviewed}>
            {busy ? 'Salvando…' : offer ? 'Confirmar alterações' : 'Confirmar publicação'}
          </Button>
        </section>
      )}
    </form>
  );
}
