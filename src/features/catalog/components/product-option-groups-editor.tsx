'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowDown, ArrowUp, MoreHorizontal, Pencil, Plus, Trash2 } from 'lucide-react';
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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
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
  moveOptionGroupAction,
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

function groupSummary(group: ProductOptionGroup) {
  const parts = [group.isRequired ? 'Obrigatório' : 'Opcional'];
  if (group.isMultiple) {
    parts.push(
      group.minSelections > 0
        ? `de ${group.minSelections} a ${group.maxSelections} escolhas`
        : `até ${group.maxSelections} ${group.maxSelections === 1 ? 'escolha' : 'escolhas'}`,
    );
  } else {
    parts.push('escolha 1');
  }
  parts.push(`${group.options.length} ${group.options.length === 1 ? 'opção' : 'opções'}`);
  return parts.join(' · ');
}

const rowDivider = 'border-t border-[rgb(28_25_21/0.07)]! dark:border-white/[0.07]!';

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
  const [deletingGroup, setDeletingGroup] = useState<ProductOptionGroup | null>(null);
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

  async function moveGroup(group: ProductOptionGroup, direction: 'up' | 'down') {
    const result = await moveOptionGroupAction(group.id, direction);
    if (!result.success) {
      toast.error(result.error.message);
      return;
    }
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
    setEditingOptionId(null);
    router.refresh();
    return true;
  }

  const actions = (
    <>
      <Button
        type="button"
        className="h-12 xl:h-11"
        onClick={() => setCreatingGroup(true)}
        disabled={creatingGroup}
      >
        <Plus aria-hidden="true" /> Novo grupo
      </Button>
      <CopyOptionGroupsButton productId={productId} sources={copySources} />
    </>
  );

  return (
    <section
      aria-labelledby="addons-heading"
      className="flex flex-col gap-3 xl:gap-4 xl:rounded-[0.875rem] xl:border xl:bg-surface xl:p-5"
    >
      <div className="flex items-start gap-2 max-xl:sr-only">
        <div className="min-w-0 flex-1">
          <h2 id="addons-heading" className="text-text-primary text-base font-semibold">
            Adicionais
          </h2>
          <p className="text-text-secondary text-[0.8125rem]">
            Escolhas e acréscimos deste produto.
          </p>
        </div>
      </div>
      {/* Celular: botões depois dos grupos. Computador: logo abaixo do título. */}
      <div className="flex flex-wrap gap-2.5 max-xl:order-1 xl:gap-2">{actions}</div>

      {creatingGroup ? (
        <div className="border-border bg-surface rounded-[0.875rem] border p-4">
          <GroupForm
            productId={productId}
            sizeGroupTaken={Boolean(sizeGroup)}
            onCancel={() => setCreatingGroup(false)}
            onSaved={refreshAndClose}
          />
        </div>
      ) : null}

      {groups.length === 0 && !creatingGroup ? (
        <div className="border-border bg-surface rounded-[0.875rem] border border-dashed px-4 py-8 text-center">
          <p className="text-text-primary font-semibold">Nenhum grupo de adicionais</p>
          <p className="text-text-secondary mt-1 text-sm">
            Use grupos para tamanhos, sabores e acréscimos opcionais ou obrigatórios.
          </p>
        </div>
      ) : null}

      {groups.map((group, groupIndex) => {
        const optionsLabel =
          group.kind === 'SIZE' ? 'tamanho' : isFlavorPricing(group.pricingMode) ? 'sabor' : 'opção';
        return (
          <section
            key={group.id}
            aria-labelledby={`group-${group.id}`}
            className="border-border bg-surface overflow-hidden rounded-[0.875rem] border"
          >
            <div className="flex items-start gap-1 py-3 pr-1 pl-4">
              <div className="min-w-0 flex-1">
                <h3 id={`group-${group.id}`} className="text-text-primary text-base font-semibold">
                  {group.title}
                </h3>
                <p className="text-text-secondary text-[0.8125rem]">{groupSummary(group)}</p>
                {group.kind === 'SIZE' || isFlavorPricing(group.pricingMode) || !group.isActive ? (
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {group.kind === 'SIZE' ? <Badge variant="secondary">Tamanho</Badge> : null}
                    {isFlavorPricing(group.pricingMode) ? (
                      <Badge variant="secondary">{pricingModeLabel(group.pricingMode)}</Badge>
                    ) : null}
                    {!group.isActive ? <Badge variant="warning">Fora do cardápio</Badge> : null}
                  </div>
                ) : null}
                {group.description ? (
                  <p className="text-text-secondary mt-1 text-sm">{group.description}</p>
                ) : null}
              </div>
              <DropdownMenu>
                <DropdownMenuTrigger
                  aria-label={`Ações do grupo ${group.title}: editar, mover, excluir`}
                  className="text-text-secondary hover:bg-surface-secondary focus-visible:ring-brand-500 flex size-11 shrink-0 items-center justify-center rounded-[0.625rem] focus-visible:ring-2 focus-visible:outline-none"
                >
                  <MoreHorizontal className="size-5" aria-hidden="true" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-52">
                  <DropdownMenuItem onSelect={() => setEditingGroupId(group.id)}>
                    <Pencil aria-hidden="true" /> Editar grupo
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    disabled={groupIndex === 0}
                    onSelect={() => void moveGroup(group, 'up')}
                  >
                    <ArrowUp aria-hidden="true" /> Mover para cima
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    disabled={groupIndex === groups.length - 1}
                    onSelect={() => void moveGroup(group, 'down')}
                  >
                    <ArrowDown aria-hidden="true" /> Mover para baixo
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    className="text-error focus:text-error"
                    onSelect={() => setDeletingGroup(group)}
                  >
                    <Trash2 aria-hidden="true" /> Excluir grupo
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>

            {editingGroupId === group.id ? (
              <div className={`${rowDivider} p-4`}>
                <GroupForm
                  productId={productId}
                  group={group}
                  sizeGroupTaken={Boolean(sizeGroup && sizeGroup.id !== group.id)}
                  onCancel={() => setEditingGroupId(null)}
                  onSaved={refreshAndClose}
                />
              </div>
            ) : null}

            {group.options.length === 0 ? (
              <p className={`${rowDivider} text-text-secondary px-4 py-4 text-sm`}>
                Adicione ao menos uma opção para este grupo aparecer no produto.
              </p>
            ) : (
              group.options.map((option, optionIndex) => {
                const editing = editingOptionId === option.id;
                return (
                  <div key={option.id} className={rowDivider}>
                    <div className="flex items-center">
                      <button
                        type="button"
                        aria-expanded={editing}
                        onClick={() => setEditingOptionId(editing ? null : option.id)}
                        className="hover:bg-surface-secondary focus-visible:ring-brand-500 flex min-h-16 min-w-0 flex-1 items-center gap-3 py-2 pr-1 pl-4 text-left focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset"
                      >
                        {option.imageAssetId ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={tenantStoreAssetUrl(option.imageAssetId, 192)}
                            alt=""
                            className="size-10 shrink-0 rounded-lg object-cover"
                          />
                        ) : null}
                        <span className="flex min-w-0 flex-col gap-0.5">
                          <span className="text-text-primary text-[0.9375rem] font-semibold break-words">
                            {option.name}
                          </span>
                          <span className="text-text-secondary text-[0.8125rem]">
                            {optionPriceSummary(group, option, sizes)}
                            {group.kind === 'SIZE' && sizeFlavorLimitLabel(option.maxFlavors)
                              ? ` · ${sizeFlavorLimitLabel(option.maxFlavors)}`
                              : ''}
                          </span>
                        </span>
                        <span className="sr-only">
                          {editing ? '(fechar edição)' : '(editar)'}
                        </span>
                      </button>
                      <OptionAvailabilityToggle
                        optionId={option.id}
                        optionName={option.name}
                        isAvailable={option.isAvailable}
                      />
                    </div>
                    {editing ? (
                      <div className="bg-surface-secondary/60 px-4 pt-1 pb-4">
                        <OptionForm
                          groupId={group.id}
                          isFlavor={isFlavorPricing(group.pricingMode)}
                          isSize={group.kind === 'SIZE'}
                          sizes={sizes}
                          option={option}
                          onCancel={() => setEditingOptionId(null)}
                          onSaved={refreshAndClose}
                        />
                        <div className="border-border mt-3 flex flex-wrap items-center justify-between gap-2 border-t pt-3">
                          <CatalogOrderControls
                            id={option.id}
                            kind="option"
                            label={`${optionsLabel} ${option.name}`}
                            canMoveUp={optionIndex > 0}
                            canMoveDown={optionIndex < group.options.length - 1}
                          />
                          <ConfirmDialog
                            title={`Excluir “${option.name}”?`}
                            description="A opção deixa de aparecer neste produto. Pedidos anteriores não mudam."
                            confirmLabel="Excluir opção"
                            destructive
                            onConfirm={() => deleteOption(option)}
                            trigger={
                              <Button
                                type="button"
                                variant="ghost"
                                className="text-error hover:bg-error-light hover:text-error"
                              >
                                <Trash2 aria-hidden="true" /> Excluir opção
                              </Button>
                            }
                          />
                        </div>
                      </div>
                    ) : null}
                  </div>
                );
              })
            )}

            {addingOptionGroupId === group.id ? (
              <div className={`${rowDivider} p-4`}>
                <OptionForm
                  groupId={group.id}
                  isFlavor={isFlavorPricing(group.pricingMode)}
                  isSize={group.kind === 'SIZE'}
                  sizes={sizes}
                  onCancel={() => setAddingOptionGroupId(null)}
                  onSaved={refreshAndClose}
                />
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setAddingOptionGroupId(group.id)}
                className={`${rowDivider} text-brand-700 hover:bg-surface-secondary focus-visible:ring-brand-500 flex min-h-12 w-full items-center gap-2 px-4 text-sm font-semibold focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset`}
              >
                <Plus className="size-[1.125rem]" aria-hidden="true" /> Adicionar opção
              </button>
            )}
          </section>
        );
      })}

      <p className="text-text-secondary text-[0.8125rem] max-xl:order-2">
        A disponibilidade de cada opção vale na hora. Toque numa opção para editar, mudar a ordem
        ou excluir.
      </p>

      <ConfirmDialog
        open={deletingGroup !== null}
        onOpenChange={(open) => (open ? null : setDeletingGroup(null))}
        title={`Excluir “${deletingGroup?.title ?? ''}”?`}
        description="Todas as opções deste grupo também são excluídas. Pedidos já feitos não mudam."
        confirmLabel="Excluir grupo"
        destructive
        onConfirm={async () => (deletingGroup ? deleteGroup(deletingGroup) : false)}
      />
    </section>
  );
}
