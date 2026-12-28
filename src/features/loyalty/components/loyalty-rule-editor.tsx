'use client';

import { ArrowLeft, ChevronDown, LoaderCircle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import {
  CARD,
  Chips,
  COLUMNS,
  CustomerPreview,
  MAIN,
  PAGE,
  PAGE_TITLE,
  PrizeCost,
  ProductField,
  SaveError,
  SIDE,
  Stepper,
  ValueField,
} from '@/features/loyalty/components/loyalty-fields';
import {
  draftCost,
  draftPreview,
  type LoyaltyDraft,
  type LoyaltyFieldErrors,
  type LoyaltyProductOption,
} from '@/features/loyalty/loyalty-draft';
import { formatCurrency } from '@/lib/utils';

const FIELDS = 'grid gap-[1.125rem] md:grid-cols-2 md:items-start md:gap-x-8';

export const FIELD_IDS: Record<string, string> = {
  rewardValue: 'loyalty-reward-value',
  percentageBasisPoints: 'loyalty-percentage',
  maximumDiscountValue: 'loyalty-maximum-discount',
  freeProductId: 'loyalty-free-product',
  minimumOrderValue: 'loyalty-minimum-order',
  minimumEarningValue: 'loyalty-minimum-earning',
};

/** Tela de mudar a regra. O rascunho fica com quem abriu, para não se perder. */
export function LoyaltyRuleEditor({
  draft,
  products,
  advancedEnabled,
  posEnabled,
  tableOrdersEnabled,
  averageOrderValue,
  firstTime,
  errors,
  failure,
  pending,
  onChange,
  onSave,
  onClose,
}: {
  draft: LoyaltyDraft;
  products: LoyaltyProductOption[];
  advancedEnabled: boolean;
  posEnabled: boolean;
  tableOrdersEnabled: boolean;
  averageOrderValue: number | null;
  firstTime: boolean;
  errors: LoyaltyFieldErrors;
  failure: { title: string; detail?: string } | null;
  pending: boolean;
  onChange: (change: Partial<LoyaltyDraft>, errorField?: string) => void;
  onSave: () => void;
  onClose: () => void;
}) {
  const titleRef = useRef<HTMLHeadingElement>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const showMore = moreOpen || Boolean(errors.minimumEarningValue);

  useEffect(() => {
    window.scrollTo({ top: 0 });
    titleRef.current?.focus({ preventScroll: true });
  }, []);

  const minimumEarning = (
    <ValueField
      id={FIELD_IDS.minimumEarningValue!}
      label="Só contar pedidos a partir de"
      hint="Opcional. Vale o valor dos itens, sem entrega."
      value={draft.minimumEarningValue}
      onChange={(value) => onChange({ minimumEarningValue: value }, 'minimumEarningValue')}
      errors={errors.minimumEarningValue}
    />
  );

  const counter = posEnabled ? (
    <OptionSwitch
      id="loyalty-counter"
      label="Usar prêmio no balcão"
      hint="A equipe digita o telefone no PDV e aplica."
      checked={draft.counterRedemptionEnabled}
      onChange={(counterRedemptionEnabled) => onChange({ counterRedemptionEnabled })}
    />
  ) : null;
  const table = tableOrdersEnabled ? (
    <OptionSwitch
      id="loyalty-table"
      label="Contar pedidos na mesa"
      hint="Para quem entrou na conta. Cada visita vale um pedido."
      checked={draft.dineInEarningEnabled}
      onChange={(dineInEarningEnabled) => onChange({ dineInEarningEnabled })}
    />
  ) : null;

  return (
    <form
      noValidate
      className={PAGE}
      onSubmit={(event) => {
        event.preventDefault();
        onSave();
      }}
    >
      <div className="mb-1 flex min-h-11 items-center gap-2">
        <button
          type="button"
          aria-label="Voltar para a Fidelidade"
          disabled={pending}
          onClick={onClose}
          className="focus-visible:ring-brand-600 -ml-3 grid size-11 shrink-0 place-items-center rounded-lg focus-visible:ring-2 focus-visible:outline-none"
        >
          <ArrowLeft className="size-5" aria-hidden="true" />
        </button>
        <h1 ref={titleRef} tabIndex={-1} className={`${PAGE_TITLE} outline-none`}>
          {firstTime ? 'Ajustar regra' : 'Mudar regra'}
        </h1>
      </div>

      <div className={COLUMNS}>
        <fieldset disabled={pending} className={`${CARD} ${MAIN} ${FIELDS}`}>
          <legend className="sr-only">Regra da fidelidade</legend>
          <Stepper
            label="Pedidos para ganhar"
            min={2}
            max={20}
            value={draft.requiredOrders}
            onChange={(requiredOrders) => onChange({ requiredOrders })}
          />
          {advancedEnabled ? (
            <div className="md:col-span-full">
              <Chips
                legend="Prêmio"
                name="rewardType"
                value={draft.rewardType}
                onChange={(rewardType) => onChange({ rewardType })}
                options={[
                  { value: 'FIXED_DISCOUNT', label: 'Em reais', spoken: 'Desconto em reais' },
                  { value: 'PERCENT_DISCOUNT', label: 'Em %', spoken: 'Desconto em porcentagem' },
                  { value: 'FREE_PRODUCT', label: 'Produto grátis' },
                ]}
              />
            </div>
          ) : null}
          {draft.rewardType === 'FIXED_DISCOUNT' ? (
            <ValueField
              id={FIELD_IDS.rewardValue!}
              label="Valor do desconto"
              value={draft.rewardValue}
              onChange={(rewardValue) => onChange({ rewardValue }, 'rewardValue')}
              errors={errors.rewardValue}
            />
          ) : draft.rewardType === 'PERCENT_DISCOUNT' ? (
            <>
              <ValueField
                id={FIELD_IDS.percentageBasisPoints!}
                label="Porcentagem"
                unit="%"
                value={draft.percentage}
                onChange={(percentage) => onChange({ percentage }, 'percentageBasisPoints')}
                errors={errors.percentageBasisPoints}
              />
              <ValueField
                id={FIELD_IDS.maximumDiscountValue!}
                label="Desconto até"
                hint="Opcional"
                value={draft.maximumDiscount}
                onChange={(maximumDiscount) =>
                  onChange({ maximumDiscount }, 'maximumDiscountValue')
                }
                errors={errors.maximumDiscountValue}
              />
            </>
          ) : (
            <div className="md:col-span-full">
              <ProductField
                id={FIELD_IDS.freeProductId!}
                value={draft.freeProductId}
                products={products}
                onChange={(freeProductId) => onChange({ freeProductId }, 'freeProductId')}
                errors={errors.freeProductId}
              />
            </div>
          )}
          <ValueField
            id={FIELD_IDS.minimumOrderValue!}
            label="Pedido mínimo para usar"
            value={draft.minimumOrderValue}
            onChange={(value) => onChange({ minimumOrderValue: value }, 'minimumOrderValue')}
            errors={errors.minimumOrderValue}
          />
          {!advancedEnabled ? (
            <>
              {minimumEarning}
              {counter}
              {table}
            </>
          ) : showMore ? (
            <div className={`border-border border-t pt-4 md:col-span-full ${FIELDS}`}>
              <Chips
                legend="Validade do prêmio"
                name="validityDays"
                value={draft.validityDays}
                onChange={(validityDays) => onChange({ validityDays })}
                options={[
                  { value: 30, label: '30 dias' },
                  { value: 60, label: '60', spoken: '60 dias' },
                  { value: 90, label: '90', spoken: '90 dias' },
                  { value: null, label: 'Sem prazo' },
                ]}
              />
              {minimumEarning}
              {counter}
              {table}
            </div>
          ) : (
            <button
              type="button"
              aria-expanded={false}
              onClick={() => setMoreOpen(true)}
              className="border-border focus-visible:ring-brand-600 flex min-h-11 w-full items-center justify-between gap-3 border-t pt-3 text-left focus-visible:ring-2 focus-visible:outline-none md:col-span-full"
            >
              <span>
                <span className="block font-semibold">Mais opções</span>
                <span className="text-text-secondary block text-sm">{moreSummary(draft)}</span>
              </span>
              <ChevronDown className="size-5 shrink-0" aria-hidden="true" />
            </button>
          )}
        </fieldset>

        <div className={SIDE}>
          <CustomerPreview preview={draftPreview(draft, products)} />
          <PrizeCost cost={draftCost(draft, products, averageOrderValue)} />
          {firstTime ? null : (
            <p className="text-text-secondary text-[0.8125rem]">
              Quem já começou a juntar continua com a regra antiga até ganhar o prêmio.
            </p>
          )}
          {failure ? <SaveError {...failure} /> : null}
          <Button
            type="submit"
            disabled={pending}
            className="h-12 w-full rounded-[0.625rem] text-base"
          >
            {pending ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : null}
            {pending ? 'Salvando…' : firstTime ? 'Ligar fidelidade' : 'Salvar'}
          </Button>
        </div>
      </div>
    </form>
  );
}

function OptionSwitch({
  id,
  label,
  hint,
  checked,
  onChange,
}: {
  id: string;
  label: string;
  hint: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <div className="border-border flex items-center justify-between gap-4 border-t pt-4 md:col-span-full">
      <label htmlFor={id} className="min-w-0 flex-1 cursor-pointer">
        <span className="block font-semibold">{label}</span>
        <span id={`${id}-hint`} className="text-text-secondary block text-sm">
          {hint}
        </span>
      </label>
      <Switch
        id={id}
        aria-describedby={`${id}-hint`}
        checked={checked}
        onCheckedChange={onChange}
      />
    </div>
  );
}

function moreSummary(draft: LoyaltyDraft) {
  const validity = draft.validityDays ? `Validade de ${draft.validityDays} dias` : 'Sem prazo';
  const minimum = Number(draft.minimumEarningValue.replace(/\./g, '').replace(',', '.'));
  const counter = draft.counterRedemptionEnabled ? ' · prêmio no balcão' : '';
  const table = draft.dineInEarningEnabled ? ' · mesa conta' : '';
  return `${validity} · ${
    minimum > 0
      ? `conta a partir de ${formatCurrency(Math.round(minimum * 100))}`
      : 'todo pedido conta'
  }${counter}${table}`;
}
