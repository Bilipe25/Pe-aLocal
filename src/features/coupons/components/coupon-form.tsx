'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';

import { FormMessage } from '@/components/shared/form-message';
import { FormSubmitButton } from '@/components/shared/form-submit-button';
import { PreservingForm } from '@/components/shared/preserving-form';
import { PriceInput } from '@/components/shared/price-input';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { createCouponAction, updateCouponAction } from '@/features/coupons/actions';
import { isoToStoreLocalInput, storeLocalInputToIso } from '@/lib/store-local-time';

export interface CouponData {
  id: string;
  code: string;
  type: 'PERCENTAGE' | 'FIXED';
  value: number;
  minOrderValue: number | null;
  maxDiscount: number | null;
  maxUsages: number | null;
  maxUsesPerCustomer?: number | null;
  usageCount: number;
  isActive: boolean;
  startsAt: string | null;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Cupom pré-preenchido (sugestão do assistente). */
export interface CouponDraft {
  code: string;
  type: 'PERCENTAGE' | 'FIXED';
  /** Percentual ou valor em reais. */
  value: number;
}

interface CouponFormProps {
  coupon?: CouponData;
  draft?: CouponDraft;
  /** Fuso da loja: as datas do formulário valem no horário dela. */
  timeZone: string;
  onCancel?: () => void;
  onSaved?: () => void;
}

function normalizeDate(formData: FormData, field: 'startsAt' | 'expiresAt', timeZone: string) {
  const value = formData.get(field);
  if (typeof value === 'string' && value) {
    const iso = storeLocalInputToIso(value, timeZone);
    if (iso) formData.set(field, iso);
  }
}

export function CouponForm({ coupon, draft, timeZone, onCancel, onSaved }: CouponFormProps) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [type, setType] = useState<CouponData['type']>(coupon?.type ?? draft?.type ?? 'PERCENTAGE');
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [percent, setPercent] = useState<number>(
    coupon?.type === 'PERCENTAGE' ? coupon.value : draft?.type === 'PERCENTAGE' ? draft.value : 10,
  );
  const prefix = coupon ? `coupon-${coupon.id}` : 'coupon-new';

  function fieldError(field: string) {
    const message = fieldErrors[field];
    if (!message) return null;
    return (
      <p id={`${prefix}-${field}-error`} className="text-error text-sm font-medium" role="alert">
        {message}
      </p>
    );
  }

  function describedBy(field: string, hint?: string) {
    return [hint, fieldErrors[field] ? `${prefix}-${field}-error` : null]
      .filter(Boolean)
      .join(' ') || undefined;
  }

  async function handleSubmit(formData: FormData) {
    setError(null);
    setFieldErrors({});
    normalizeDate(formData, 'startsAt', timeZone);
    normalizeDate(formData, 'expiresAt', timeZone);
    const result = coupon
      ? await updateCouponAction(coupon.id, formData)
      : await createCouponAction(formData);

    if (!result.success) {
      // O servidor devolve a mensagem de cada campo; mostramos embaixo dele.
      const details = Array.isArray(result.error.details) ? result.error.details : [];
      const byField: Record<string, string> = {};
      for (const detail of details as Array<{ path?: unknown; message?: unknown }>) {
        if (typeof detail?.path === 'string' && typeof detail.message === 'string') {
          byField[detail.path] ??= detail.message;
        }
      }
      setFieldErrors(byField);
      const first = Object.values(byField)[0];
      const message = first ? `${result.error.message} ${first}` : result.error.message;
      setError(message);
      toast.error(message);
      return;
    }

    toast.success(coupon ? 'Cupom atualizado.' : 'Cupom criado.');
    if (!coupon) {
      formRef.current?.reset();
      setType('PERCENTAGE');
      setPercent(10);
    }
    onSaved?.();
    router.refresh();
  }

  return (
    <PreservingForm ref={formRef} action={handleSubmit} className="space-y-5">
      <FormMessage message={error} />

      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor={`${prefix}-code`}>Código do cupom</Label>
          <Input
            id={`${prefix}-code`}
            name="code"
            required
            minLength={3}
            maxLength={32}
            autoCapitalize="characters"
            autoComplete="off"
            defaultValue={coupon?.code ?? draft?.code ?? ''}
            placeholder="BEMVINDO10"
            className="font-mono uppercase"
            aria-invalid={Boolean(fieldErrors.code)}
            aria-describedby={describedBy('code', `${prefix}-code-hint`)}
          />
          <p id={`${prefix}-code-hint`} className="text-text-secondary text-sm">
            Letras sem acento, números, hífen ou sublinhado.
          </p>
          {fieldError('code')}
        </div>

        <div className="space-y-2">
          <Label htmlFor={`${prefix}-type`}>Tipo de desconto</Label>
          <select
            id={`${prefix}-type`}
            name="type"
            value={type}
            onChange={(event) => setType(event.target.value as CouponData['type'])}
            className="border-border bg-surface text-text-primary focus-visible:ring-brand-500 h-11 w-full rounded-lg border px-3 text-sm focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
          >
            <option value="PERCENTAGE">Percentual</option>
            <option value="FIXED">Valor fixo</option>
          </select>
          {coupon && coupon.usageCount > 0 ? (
            <p className="text-text-secondary text-sm">
              Este cupom já foi usado. Mudar o tipo ou o valor vale só para os próximos pedidos; os
              pedidos já feitos mantêm o desconto que tiveram.
            </p>
          ) : null}
        </div>

        <div className="space-y-2">
          <Label htmlFor={`${prefix}-value`}>
            {type === 'PERCENTAGE' ? 'Percentual de desconto' : 'Valor do desconto'}
          </Label>
          {type === 'PERCENTAGE' ? (
            <div className="relative">
              <Input
                id={`${prefix}-value`}
                name="value"
                type="number"
                inputMode="numeric"
                min={1}
                max={100}
                step={1}
                required
                value={Number.isFinite(percent) ? percent : ''}
                onChange={(event) => setPercent(event.target.valueAsNumber)}
                aria-invalid={Boolean(fieldErrors.value)}
                aria-describedby={describedBy('value')}
                className="pr-10"
              />
              <span
                className="text-text-secondary pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-sm"
                aria-hidden="true"
              >
                %
              </span>
            </div>
          ) : (
            <PriceInput
              id={`${prefix}-value`}
              name="value"
              required
              defaultPrice={
                coupon?.type === 'FIXED'
                  ? coupon.value / 100
                  : draft?.type === 'FIXED'
                    ? draft.value
                    : 5
              }
            />
          )}
          {type === 'PERCENTAGE' && percent >= 100 ? (
            <p className="text-warning text-sm font-medium" role="status">
              Com 100% os itens saem de graça. Use o desconto máximo para limitar o valor.
            </p>
          ) : null}
          {fieldError('value')}
        </div>

        <div className="space-y-2">
          <Label htmlFor={`${prefix}-minimum`}>Pedido mínimo para usar</Label>
          <PriceInput
            id={`${prefix}-minimum`}
            name="minOrderValue"
            defaultPrice={(coupon?.minOrderValue ?? 0) / 100}
            aria-describedby={`${prefix}-minimum-hint`}
          />
          <p id={`${prefix}-minimum-hint`} className="text-text-secondary text-sm">
            Conta o valor dos itens já com as promoções automáticas, sem a entrega.
          </p>
          {fieldError('minOrderValue')}
        </div>

        {type === 'PERCENTAGE' ? (
          <div className="space-y-2">
            <Label htmlFor={`${prefix}-maximum`}>Desconto máximo</Label>
            <PriceInput
              id={`${prefix}-maximum`}
              name="maxDiscount"
              defaultPrice={(coupon?.maxDiscount ?? 0) / 100}
            />
            <p className="text-text-secondary text-sm">Use R$ 0,00 para não limitar.</p>
            {fieldError('maxDiscount')}
          </div>
        ) : (
          <input type="hidden" name="maxDiscount" value="" />
        )}

        <div className="space-y-2">
          <Label htmlFor={`${prefix}-uses`}>Limite total de usos</Label>
          <Input
            id={`${prefix}-uses`}
            name="maxUsages"
            type="number"
            inputMode="numeric"
            min={Math.max(1, coupon?.usageCount ?? 1)}
            step={1}
            defaultValue={coupon?.maxUsages ?? ''}
            placeholder="Sem limite"
            aria-invalid={Boolean(fieldErrors.maxUsages)}
            aria-describedby={describedBy('maxUsages')}
          />
          {fieldError('maxUsages')}
          {coupon && coupon.usageCount > 0 && (
            <p className="text-text-secondary text-sm">
              O cupom já foi usado {coupon.usageCount} {coupon.usageCount === 1 ? 'vez' : 'vezes'}.
            </p>
          )}
        </div>

        <div className="space-y-2">
          <Label htmlFor={`${prefix}-per-customer`}>Usos por cliente</Label>
          <Input
            id={`${prefix}-per-customer`}
            name="maxUsesPerCustomer"
            type="number"
            inputMode="numeric"
            min={1}
            step={1}
            defaultValue={coupon?.maxUsesPerCustomer ?? ''}
            placeholder="Sem limite"
            aria-invalid={Boolean(fieldErrors.maxUsesPerCustomer)}
            aria-describedby={describedBy('maxUsesPerCustomer', `${prefix}-per-customer-hint`)}
          />
          <p id={`${prefix}-per-customer-hint`} className="text-text-secondary text-sm">
            Contado pelo telefone informado no pedido. Use 1 para cupom de primeira compra. Não impede quem informa outro número.
          </p>
          {fieldError('maxUsesPerCustomer')}
        </div>

        <div className="space-y-2">
          <Label htmlFor={`${prefix}-starts`}>Início da validade</Label>
          <Input
            id={`${prefix}-starts`}
            name="startsAt"
            type="datetime-local"
            defaultValue={isoToStoreLocalInput(coupon?.startsAt, timeZone)}
            aria-invalid={Boolean(fieldErrors.startsAt)}
            aria-describedby={describedBy('startsAt')}
          />
          {fieldError('startsAt')}
        </div>

        <div className="space-y-2">
          <Label htmlFor={`${prefix}-expires`}>Fim da validade</Label>
          <Input
            id={`${prefix}-expires`}
            name="expiresAt"
            type="datetime-local"
            defaultValue={isoToStoreLocalInput(coupon?.expiresAt, timeZone)}
            aria-invalid={Boolean(fieldErrors.expiresAt)}
            aria-describedby={describedBy('expiresAt')}
          />
          {fieldError('expiresAt')}
        </div>
      </div>

      <div className="border-border flex min-h-16 items-center justify-between gap-4 rounded-lg border px-3">
        <div>
          <Label htmlFor={`${prefix}-active`}>Cupom ativo</Label>
          <p className="text-text-secondary mt-1 text-sm">
            O checkout ainda respeita período, mínimo e limite de usos.
          </p>
        </div>
        <input type="hidden" name="isActive" value="false" />
        <Switch
          id={`${prefix}-active`}
          name="isActive"
          defaultChecked={coupon?.isActive ?? true}
          value="true"
        />
      </div>

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        {onCancel && (
          <Button type="button" variant="ghost" onClick={onCancel}>
            Cancelar
          </Button>
        )}
        <FormSubmitButton pendingLabel={coupon ? 'Salvando cupom…' : 'Criando cupom…'}>
          {coupon ? 'Salvar alterações' : 'Criar cupom'}
        </FormSubmitButton>
      </div>
    </PreservingForm>
  );
}
