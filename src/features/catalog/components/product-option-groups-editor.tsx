'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';

import {
  isFlavorPricing,
  pricingModeLabel,
  type OptionGroupPricingMode,
} from '@/domain/catalog/option-pricing';
import { FormMessage } from '@/components/shared/form-message';
import { FormSubmitButton } from '@/components/shared/form-submit-button';
import { PreservingForm } from '@/components/shared/preserving-form';
import { PriceInput } from '@/components/shared/price-input';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import {
  CopyOptionGroupsButton,
  type CopyableProductGroups,
} from '@/features/catalog/components/copy-option-groups';
import { OptionAvailabilityToggle } from '@/features/catalog/components/option-availability-toggle';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import {
  createOptionAction,
  createOptionGroupAction,
  deleteOptionAction,
  deleteOptionGroupAction,
  updateOptionAction,
  updateOptionGroupAction,
} from '@/features/catalog/actions';
import { sizeFlavorLimitLabel, type OptionGroupKind } from '@/domain/catalog/pizza-sizes';
import { tenantStoreAssetUrl } from '@/features/assets/urls';
import { formatCurrency } from '@/lib/utils';
import { CatalogOrderControls } from './catalog-order-controls';
import { OptionImageUpload } from './option-image-upload';

interface ProductOption {
  id: string;
  name: string;
  price: number;
  description: string | null;
  imageAssetId: string | null;
  maxFlavors: number | null;
  sizePrices: { sizeOptionId: string; price: number }[];
  isAvailable: boolean;
  sortOrder: number;
}

interface SizeChoice {
  id: string;
  name: string;
}

interface ProductOptionGroup {
  id: string;
  title: string;
  description: string | null;
  isRequired: boolean;
  isMultiple: boolean;
  minSelections: number;
  maxSelections: number;
  pricingMode: OptionGroupPricingMode;
  kind: OptionGroupKind;
  sortOrder: number;
  isActive: boolean;
  options: ProductOption[];
}

interface GroupFormProps {
  productId: string;
  group?: ProductOptionGroup;
  /** Outro grupo do produto já é de tamanhos. */
  sizeGroupTaken: boolean;
  onCancel: () => void;
  onSaved: () => void;
}

function GroupForm({ productId, group, sizeGroupTaken, onCancel, onSaved }: GroupFormProps) {
  const [error, setError] = useState<string | null>(null);
  const [kind, setKind] = useState<OptionGroupKind>(group?.kind ?? 'STANDARD');
  const isSize = kind === 'SIZE';
  const [isMultiple, setIsMultiple] = useState(group?.isMultiple ?? false);
  const [pricingMode, setPricingMode] = useState<OptionGroupPricingMode>(
    group?.pricingMode ?? 'SUM',
  );
  const prefix = group ? `group-${group.id}` : 'group-new';

  async function handleSubmit(formData: FormData) {
    setError(null);
    const result = group
      ? await updateOptionGroupAction(group.id, formData)
      : await createOptionGroupAction(formData);
    if (!result.success) {
      setError(result.error.message);
      toast.error(result.error.message);
      return;
    }
    toast.success(group ? 'Grupo de adicionais atualizado.' : 'Grupo de adicionais criado.');
    onSaved();
  }

  return (
    <PreservingForm action={handleSubmit} className="bg-surface-secondary space-y-4 rounded-xl p-4">
      <FormMessage message={error} />
      {!group && <input type="hidden" name="productId" value={productId} />}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2 sm:col-span-2">
          <Label htmlFor={`${prefix}-title`}>Nome do grupo</Label>
          <Input
            id={`${prefix}-title`}
            name="title"
            required
            defaultValue={group?.title ?? ''}
            placeholder="Ex.: Escolha o ponto da carne"
          />
        </div>
        <div className="space-y-2 sm:col-span-2">
          <Label htmlFor={`${prefix}-description`}>Orientação para o cliente</Label>
          <Textarea
            id={`${prefix}-description`}
            name="description"
            rows={2}
            defaultValue={group?.description ?? ''}
            placeholder="Explique como escolher, se necessário."
          />
        </div>
        <input type="hidden" name="sortOrder" value={group?.sortOrder ?? 0} />
        <div className="space-y-2 sm:col-span-2">
          <Label htmlFor={`${prefix}-kind`}>Tipo do grupo</Label>
          <select
            id={`${prefix}-kind`}
            name="kind"
            value={kind}
            onChange={(event) => setKind(event.target.value as OptionGroupKind)}
            aria-describedby={`${prefix}-kind-help`}
            className="border-border bg-surface text-text-primary focus-visible:ring-brand-500 flex h-11 w-full rounded-lg border px-3 py-2 text-sm focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
          >
            <option value="STANDARD">Comum (sabores, bordas, adicionais)</option>
            <option value="SIZE" disabled={sizeGroupTaken && group?.kind !== 'SIZE'}>
              Tamanho da pizza
            </option>
          </select>
          <p id={`${prefix}-kind-help`} className="text-text-secondary text-sm">
            {isSize
              ? 'Cadastre Pequena, Média, Grande… Em cada tamanho você define até quantos sabores cabem, e em cada sabor, o preço por tamanho. O cliente escolhe um tamanho.'
              : sizeGroupTaken
                ? 'Este produto já tem um grupo de tamanhos.'
                : 'Para pizza com vários tamanhos no mesmo produto, crie um grupo do tipo “Tamanho da pizza”.'}
          </p>
        </div>
        {!isSize && (
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor={`${prefix}-pricingMode`}>Como cobrar</Label>
            <select
              id={`${prefix}-pricingMode`}
              name="pricingMode"
              value={pricingMode}
              onChange={(event) => {
                const next = event.target.value as OptionGroupPricingMode;
                setPricingMode(next);
                // Sabores pedem várias escolhas (meio a meio, 3 sabores).
                if (isFlavorPricing(next)) setIsMultiple(true);
              }}
              aria-describedby={`${prefix}-pricingMode-help`}
              className="border-border bg-surface text-text-primary focus-visible:ring-brand-500 flex h-11 w-full rounded-lg border px-3 py-2 text-sm focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
            >
              <option value="SUM">Somar o preço de cada opção (adicionais, bordas)</option>
              <option value="AVERAGE">Sabores: cobrar a média dos sabores escolhidos</option>
              <option value="HIGHEST">Sabores: cobrar o sabor mais caro</option>
            </select>
            <p id={`${prefix}-pricingMode-help`} className="text-text-secondary text-sm">
              {isFlavorPricing(pricingMode)
                ? 'Cadastre cada sabor com o preço da pizza inteira. Ex.: Calabresa R$ 48,90 e Margherita R$ 42,90 meio a meio = ' +
                  (pricingMode === 'AVERAGE' ? 'R$ 45,90.' : 'R$ 48,90.') +
                  ' Deixe o preço base do produto em R$ 0,00 ou use-o para a massa.'
                : 'Cada opção escolhida soma o próprio preço ao produto.'}
            </p>
          </div>
        )}
        {isSize ? null : isMultiple ? (
          <>
            <div className="space-y-2">
              <Label htmlFor={`${prefix}-min`}>Escolhas mínimas</Label>
              <Input
                id={`${prefix}-min`}
                name="minSelections"
                type="number"
                min={0}
                defaultValue={group?.minSelections ?? 0}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor={`${prefix}-max`}>Escolhas máximas</Label>
              <Input
                id={`${prefix}-max`}
                name="maxSelections"
                type="number"
                min={1}
                defaultValue={group?.maxSelections ?? 1}
              />
            </div>
          </>
        ) : (
          <p className="text-text-secondary text-sm sm:col-span-2">
            O cliente poderá selecionar somente uma opção deste grupo.
          </p>
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        {[
          ...(isSize
            ? []
            : [{ name: 'isRequired', label: 'Obrigatório', checked: group?.isRequired ?? false }]),
          { name: 'isActive', label: 'Grupo ativo', checked: group?.isActive ?? true },
        ].map((field) => (
          <div
            key={field.name}
            className="border-border bg-surface flex min-h-14 items-center justify-between gap-3 rounded-lg border px-3"
          >
            <Label htmlFor={`${prefix}-${field.name}`}>{field.label}</Label>
            <input type="hidden" name={field.name} value="false" />
            <Switch
              id={`${prefix}-${field.name}`}
              name={field.name}
              value="true"
              defaultChecked={field.checked}
            />
          </div>
        ))}
        {!isSize && (
          <div className="border-border bg-surface flex min-h-14 items-center justify-between gap-3 rounded-lg border px-3">
            <Label htmlFor={`${prefix}-isMultiple`}>Permitir várias opções</Label>
            <input type="hidden" name="isMultiple" value="false" />
            <Switch
              id={`${prefix}-isMultiple`}
              name="isMultiple"
              value="true"
              checked={isMultiple}
              onCheckedChange={setIsMultiple}
            />
          </div>
        )}
      </div>
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancelar
        </Button>
        <FormSubmitButton pendingLabel="Salvando grupo…">
          {group ? 'Salvar grupo' : 'Criar grupo'}
        </FormSubmitButton>
      </div>
    </PreservingForm>
  );
}

interface OptionFormProps {
  groupId: string;
  option?: ProductOption;
  /** Grupo de sabores: o preço é o da pizza inteira, não um acréscimo. */
  isFlavor: boolean;
  /** Grupo de tamanhos: pede até quantos sabores. */
  isSize: boolean;
  /** Tamanhos do produto, para o preço do sabor em cada um. */
  sizes: SizeChoice[];
  onCancel: () => void;
  onSaved: () => void;
}

function OptionForm({
  groupId,
  option,
  isFlavor,
  isSize,
  sizes,
  onCancel,
  onSaved,
}: OptionFormProps) {
  const [error, setError] = useState<string | null>(null);
  const prefix = option ? `option-${option.id}` : `option-new-${groupId}`;
  const showSizePrices = isFlavor && sizes.length > 0;
  const nameLabel = isSize ? 'Nome do tamanho' : isFlavor ? 'Nome do sabor' : 'Nome do adicional';

  async function handleSubmit(formData: FormData) {
    setError(null);
    if (showSizePrices) {
      // Preços vazios ficam de fora: o sabor usa o preço padrão nesse tamanho.
      const sizePrices = sizes.flatMap((size) => {
        const raw = String(formData.get(`sizePrice-${size.id}`) ?? '').trim();
        formData.delete(`sizePrice-${size.id}`);
        return raw === '' ? [] : [{ sizeOptionId: size.id, price: Number(raw) }];
      });
      formData.set('sizePrices', JSON.stringify(sizePrices));
    }
    const result = option
      ? await updateOptionAction(option.id, formData)
      : await createOptionAction(formData);
    if (!result.success) {
      setError(result.error.message);
      toast.error(result.error.message);
      return;
    }
    toast.success(option ? 'Opção atualizada.' : 'Opção criada.');
    onSaved();
  }

  return (
    <PreservingForm
      action={handleSubmit}
      className="border-border bg-surface space-y-3 rounded-lg border p-3"
    >
      <FormMessage message={error} />
      {!option && <input type="hidden" name="groupId" value={groupId} />}
      <input type="hidden" name="sortOrder" value={option?.sortOrder ?? 0} />
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_10rem]">
        <div className="space-y-2">
          <Label htmlFor={`${prefix}-name`}>{nameLabel}</Label>
          <Input
            id={`${prefix}-name`}
            name="name"
            required
            defaultValue={option?.name ?? ''}
            placeholder={isSize ? 'Ex.: Grande' : isFlavor ? 'Ex.: Calabresa' : 'Ex.: Bacon extra'}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor={`${prefix}-price`}>
            {showSizePrices ? 'Preço padrão' : isFlavor ? 'Preço inteiro' : 'Acréscimo'}
          </Label>
          <PriceInput
            id={`${prefix}-price`}
            name="price"
            defaultPrice={(option?.price ?? 0) / 100}
            required
          />
        </div>
      </div>
      {(isFlavor || isSize) && (
        <div className="space-y-2">
          <Label htmlFor={`${prefix}-description`}>
            {isSize ? 'Detalhes (opcional)' : 'Ingredientes (opcional)'}
          </Label>
          <Textarea
            id={`${prefix}-description`}
            name="description"
            rows={2}
            maxLength={200}
            defaultValue={option?.description ?? ''}
            placeholder={
              isSize ? 'Ex.: 8 fatias, 35 cm' : 'Ex.: Molho, mussarela, calabresa e cebola'
            }
          />
        </div>
      )}
      {isSize && (
        <div className="space-y-2 sm:max-w-xs">
          <Label htmlFor={`${prefix}-maxFlavors`}>Até quantos sabores</Label>
          <Input
            id={`${prefix}-maxFlavors`}
            name="maxFlavors"
            type="number"
            min={1}
            max={8}
            defaultValue={option?.maxFlavors ?? ''}
            placeholder="Ex.: 2"
          />
          <p className="text-text-secondary text-sm">Vazio usa o limite do grupo de sabores.</p>
        </div>
      )}
      {showSizePrices && (
        <fieldset className="space-y-2">
          <legend className="text-text-primary text-sm font-medium">Preço em cada tamanho</legend>
          <p className="text-text-secondary text-sm">
            Preço da pizza inteira neste sabor. Vazio usa o preço padrão.
          </p>
          <div className="grid gap-3 sm:grid-cols-3">
            {sizes.map((size) => {
              const current = option?.sizePrices.find((entry) => entry.sizeOptionId === size.id);
              return (
                <div key={size.id} className="space-y-1">
                  <Label htmlFor={`${prefix}-size-${size.id}`}>{size.name}</Label>
                  <PriceInput
                    id={`${prefix}-size-${size.id}`}
                    name={`sizePrice-${size.id}`}
                    defaultPrice={current ? current.price / 100 : null}
                  />
                </div>
              );
            })}
          </div>
        </fieldset>
      )}
      {option && isFlavor && (
        <div className="space-y-2">
          <p className="text-text-primary text-sm font-medium">Foto do sabor (opcional)</p>
          <OptionImageUpload
            optionId={option.id}
            optionName={option.name}
            imageAssetId={option.imageAssetId}
          />
        </div>
      )}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="border-border flex min-h-14 items-center justify-between gap-4 rounded-lg border px-3 sm:min-w-52">
          <Label htmlFor={`${prefix}-available`}>Disponível</Label>
          <input type="hidden" name="isAvailable" value="false" />
          <Switch
            id={`${prefix}-available`}
            name="isAvailable"
            value="true"
            defaultChecked={option?.isAvailable ?? true}
          />
        </div>
        <div className="flex flex-col-reverse gap-2 sm:flex-row">
          <Button type="button" variant="ghost" onClick={onCancel}>
            Cancelar
          </Button>
          <FormSubmitButton pendingLabel="Salvando…">
            {option ? 'Salvar' : 'Adicionar'}
          </FormSubmitButton>
        </div>
      </div>
    </PreservingForm>
  );
}

function optionPriceSummary(
  group: ProductOptionGroup,
  option: ProductOption,
  sizes: SizeChoice[],
): string {
  if (isFlavorPricing(group.pricingMode)) {
    if (sizes.length === 0) return formatCurrency(option.price);
    return sizes
      .map((size) => {
        const price =
          option.sizePrices.find((entry) => entry.sizeOptionId === size.id)?.price ?? option.price;
        return `${size.name} ${formatCurrency(price)}`;
      })
      .join(' · ');
  }
  return option.price ? `+ ${formatCurrency(option.price)}` : 'Sem acréscimo';
}

export function ProductOptionGroupsEditor({
  productId,
  groups,
  copySources = [],
}: {
  productId: string;
  groups: ProductOptionGroup[];
  copySources?: CopyableProductGroups[];
}) {
  const router = useRouter();
  const [creatingGroup, setCreatingGroup] = useState(false);
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [addingOptionGroupId, setAddingOptionGroupId] = useState<string | null>(null);
  const [editingOptionId, setEditingOptionId] = useState<string | null>(null);
  const sizeGroup = groups.find((group) => group.kind === 'SIZE');
  const sizes: SizeChoice[] =
    sizeGroup?.options.map((option) => ({ id: option.id, name: option.name })) ?? [];

  function refreshAndClose() {
    setCreatingGroup(false);
    setEditingGroupId(null);
    setAddingOptionGroupId(null);
    setEditingOptionId(null);
    router.refresh();
  }

  async function deleteGroup(group: ProductOptionGroup) {
    const result = await deleteOptionGroupAction(group.id);
    if (!result.success) {
      toast.error(result.error.message);
      return false;
    }
    toast.success(`Grupo “${group.title}” excluído.`);
    router.refresh();
    return true;
  }

  async function deleteOption(option: ProductOption) {
    const result = await deleteOptionAction(option.id);
    if (!result.success) {
      toast.error(result.error.message);
      return false;
    }
    toast.success(`Adicional “${option.name}” excluído.`);
    router.refresh();
    return true;
  }

  return (
    <section
      className="border-border bg-surface mt-6 rounded-xl border p-4 sm:p-6"
      aria-labelledby="addons-heading"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="addons-heading" className="text-text-primary text-xl font-semibold">
            Grupos de adicionais
          </h2>
          <p className="text-text-secondary mt-1 text-sm">
            Configure escolhas, complementos e acréscimos deste produto.
          </p>
        </div>
        {!creatingGroup && (
          <div className="flex flex-wrap gap-2">
            <CopyOptionGroupsButton productId={productId} sources={copySources} />
            <Button type="button" onClick={() => setCreatingGroup(true)}>
              <Plus aria-hidden="true" /> Novo grupo
            </Button>
          </div>
        )}
      </div>

      {creatingGroup && (
        <div className="mt-5">
          <GroupForm
            productId={productId}
            sizeGroupTaken={Boolean(sizeGroup)}
            onCancel={() => setCreatingGroup(false)}
            onSaved={refreshAndClose}
          />
        </div>
      )}

      {groups.length === 0 && !creatingGroup ? (
        <div className="border-border mt-5 rounded-xl border border-dashed px-4 py-8 text-center">
          <p className="text-text-primary font-medium">Nenhum grupo configurado</p>
          <p className="text-text-secondary mt-1 text-sm">
            Use grupos para tamanhos, sabores e complementos opcionais ou obrigatórios.
          </p>
        </div>
      ) : (
        <div className="mt-5 space-y-4">
          {groups.map((group, groupIndex) => (
            <section key={group.id} className="border-border rounded-xl border">
              <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-text-primary font-semibold">{group.title}</h3>
                    {group.kind === 'SIZE' && <Badge variant="secondary">Tamanho</Badge>}
                    {group.isRequired && <Badge variant="warning">Obrigatório</Badge>}
                    {isFlavorPricing(group.pricingMode) && (
                      <Badge variant="secondary">{pricingModeLabel(group.pricingMode)}</Badge>
                    )}
                    <Badge variant={group.isActive ? 'success' : 'secondary'}>
                      {group.isActive ? 'Ativo' : 'Inativo'}
                    </Badge>
                  </div>
                  <p className="text-text-secondary mt-1 text-sm">
                    {group.isMultiple
                      ? `Escolha de ${group.minSelections} a ${group.maxSelections}`
                      : 'Escolha única'}{' '}
                    · {group.options.length} {group.options.length === 1 ? 'opção' : 'opções'}
                  </p>
                  {group.description && (
                    <p className="text-text-secondary mt-1 text-sm">{group.description}</p>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  <CatalogOrderControls
                    id={group.id}
                    kind="optionGroup"
                    label={`grupo ${group.title}`}
                    canMoveUp={groupIndex > 0}
                    canMoveDown={groupIndex < groups.length - 1}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setEditingGroupId(group.id)}
                  >
                    <Pencil aria-hidden="true" /> Editar grupo
                  </Button>
                  <ConfirmDialog
                    title={`Excluir “${group.title}”?`}
                    description="Todos os adicionais deste grupo também serão excluídos. Essa ação não altera pedidos já realizados."
                    confirmLabel="Excluir grupo"
                    destructive
                    onConfirm={() => deleteGroup(group)}
                    trigger={
                      <Button
                        type="button"
                        variant="ghost"
                        className="text-error hover:bg-error-light hover:text-error"
                      >
                        <Trash2 aria-hidden="true" /> Excluir
                      </Button>
                    }
                  />
                </div>
              </div>

              {editingGroupId === group.id && (
                <div className="border-border border-t p-4">
                  <GroupForm
                    productId={productId}
                    group={group}
                    sizeGroupTaken={Boolean(sizeGroup && sizeGroup.id !== group.id)}
                    onCancel={() => setEditingGroupId(null)}
                    onSaved={refreshAndClose}
                  />
                </div>
              )}

              <div className="border-border border-t p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-text-primary text-sm font-semibold">
                    {group.kind === 'SIZE'
                      ? 'Tamanhos'
                      : isFlavorPricing(group.pricingMode)
                        ? 'Sabores'
                        : 'Adicionais'}
                  </h4>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => setAddingOptionGroupId(group.id)}
                  >
                    <Plus aria-hidden="true" /> Adicionar opção
                  </Button>
                </div>
                {addingOptionGroupId === group.id && (
                  <div className="mt-3">
                    <OptionForm
                      groupId={group.id}
                      isFlavor={isFlavorPricing(group.pricingMode)}
                      isSize={group.kind === 'SIZE'}
                      sizes={sizes}
                      onCancel={() => setAddingOptionGroupId(null)}
                      onSaved={refreshAndClose}
                    />
                  </div>
                )}
                {group.options.length === 0 ? (
                  <p className="text-text-secondary mt-3 text-sm">
                    Adicione ao menos uma opção para este grupo aparecer no produto.
                  </p>
                ) : (
                  <div className="divide-border border-border mt-3 divide-y rounded-lg border">
                    {group.options.map((option, optionIndex) => (
                      <div key={option.id}>
                        <div className="flex flex-col gap-2 px-3 py-3 sm:flex-row sm:items-center">
                          {option.imageAssetId && (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={tenantStoreAssetUrl(option.imageAssetId, 192)}
                              alt=""
                              className="size-12 shrink-0 rounded-lg object-cover"
                            />
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="text-text-primary font-medium">{option.name}</p>
                            <p className="text-text-secondary text-sm">
                              {optionPriceSummary(group, option, sizes)}
                              {group.kind === 'SIZE' && sizeFlavorLimitLabel(option.maxFlavors)
                                ? ` · ${sizeFlavorLimitLabel(option.maxFlavors)}`
                                : ''}
                            </p>
                            {option.description && (
                              <p className="text-text-secondary mt-0.5 line-clamp-2 text-sm">
                                {option.description}
                              </p>
                            )}
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <OptionAvailabilityToggle
                              optionId={option.id}
                              optionName={option.name}
                              isAvailable={option.isAvailable}
                            />
                            <CatalogOrderControls
                              id={option.id}
                              kind="option"
                              label={`adicional ${option.name}`}
                              canMoveUp={optionIndex > 0}
                              canMoveDown={optionIndex < group.options.length - 1}
                            />
                            <Button
                              type="button"
                              variant="ghost"
                              onClick={() => setEditingOptionId(option.id)}
                            >
                              <Pencil aria-hidden="true" /> Editar
                            </Button>
                            <ConfirmDialog
                              title={`Excluir “${option.name}”?`}
                              description="A opção deixará de aparecer neste produto. Pedidos anteriores não serão alterados."
                              confirmLabel="Excluir adicional"
                              destructive
                              onConfirm={() => deleteOption(option)}
                              trigger={
                                <Button
                                  type="button"
                                  variant="ghost"
                                  className="text-error hover:bg-error-light hover:text-error"
                                >
                                  <Trash2 aria-hidden="true" /> Excluir
                                </Button>
                              }
                            />
                          </div>
                        </div>
                        {editingOptionId === option.id && (
                          <div className="border-border border-t p-3">
                            <OptionForm
                              groupId={group.id}
                              isFlavor={isFlavorPricing(group.pricingMode)}
                              isSize={group.kind === 'SIZE'}
                              sizes={sizes}
                              option={option}
                              onCancel={() => setEditingOptionId(null)}
                              onSaved={refreshAndClose}
                            />
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>
          ))}
        </div>
      )}

      <div className="border-border mt-6 flex justify-end border-t pt-4">
        <Button asChild variant="outline">
          <Link href="/dashboard/catalog">Concluir edição</Link>
        </Button>
      </div>
    </section>
  );
}
