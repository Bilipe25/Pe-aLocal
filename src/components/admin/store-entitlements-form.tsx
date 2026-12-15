'use client';

import { LAYOUT_LABELS, PRESET_LABELS } from '@/components/admin/customization-labels';
import { CircleAlert, SlidersHorizontal } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';

import { ChangeScopeBadge } from '@/components/admin/change-scope-badge';
import { updateStoreEntitlementAction } from '@/features/entitlements/actions';
import { STORE_FEATURE_DEFINITIONS } from '@/domain/entitlements/store-features';
import {
  STORE_PLANS,
  detectStorePlan,
  expandUnavailableFields,
  resolveStorePlanEntitlement,
  type StorePlanEntitlement,
  type StorePlanKey,
} from '@/domain/entitlements/plans';
import {
  FULLY_AVAILABLE_ENVIRONMENT,
  unavailableEntitlementFields,
  type EntitlementEnvironmentAvailability,
} from '@/domain/entitlements/availability';
import type { MercadoPagoOperationalReadiness } from '@/lib/mercado-pago/config';
import {
  LAYOUT_TEMPLATES,
  VISUAL_PRESETS,
  type LayoutTemplate,
  type VisualPreset,
} from '@/schemas/customization';

export interface AdminStoreEntitlementItem {
  maxAssetCount: number;
  maxAssetStorageBytes: number;
  maxBanners: number;
  allowedLayoutTemplates: LayoutTemplate[];
  allowedVisualPresets: VisualPreset[];
  advancedTypographyEnabled: boolean;
  customDomainEnabled: boolean;
  platformBrandingRemovalEnabled: boolean;
  scheduledBannersEnabled: boolean;
  onlinePaymentsEnabled: boolean;
  operationalSlaEnabled: boolean;
  kdsEnabled: boolean;
  advancedReportsEnabled: boolean;
  orderPrintingEnabled: boolean;
  dineInQrEnabled: boolean;
  combosPromotionsEnabled: boolean;
  posEnabled?: boolean;
  consumerIdentityEnabled?: boolean;
  consumerConvenienceV2Enabled?: boolean;
  loyaltyEnabled?: boolean;
  loyaltyAdvancedRewardsEnabled?: boolean;
  customerRelationshipEnabled?: boolean;
}

/** Nome legível do campo citado no erro de validação do servidor. */
function fieldLabel(field: string) {
  const feature = Object.values(STORE_FEATURE_DEFINITIONS).find(
    (definition) => definition.entitlementField === field,
  );
  if (feature) return feature.label;
  const labels: Record<string, string> = {
    maxAssetCount: 'Máximo de imagens',
    maxAssetStorageBytes: 'Armazenamento',
    maxBanners: 'Máximo de banners',
    allowedLayoutTemplates: 'Layouts permitidos',
    allowedVisualPresets: 'Estilos visuais permitidos',
  };
  return labels[field] ?? field;
}

/** Recurso base de que um campo depende (ex.: Fidelidade depende de Conta do cliente). */
const FEATURE_BASE: Partial<Record<string, keyof AdminStoreEntitlementItem>> = {
  consumerConvenienceV2Enabled: 'consumerIdentityEnabled',
  loyaltyEnabled: 'consumerIdentityEnabled',
  customerRelationshipEnabled: 'consumerIdentityEnabled',
  loyaltyAdvancedRewardsEnabled: 'loyaltyEnabled',
};

function snapshot(value: AdminStoreEntitlementItem) {
  return JSON.stringify({
    ...value,
    allowedLayoutTemplates: [...value.allowedLayoutTemplates].sort(),
    allowedVisualPresets: [...value.allowedVisualPresets].sort(),
    posEnabled: value.posEnabled ?? false,
    consumerIdentityEnabled: value.consumerIdentityEnabled ?? false,
    consumerConvenienceV2Enabled: value.consumerConvenienceV2Enabled ?? false,
    loyaltyEnabled: value.loyaltyEnabled ?? false,
    loyaltyAdvancedRewardsEnabled: value.loyaltyAdvancedRewardsEnabled ?? false,
    customerRelationshipEnabled: value.customerRelationshipEnabled ?? false,
  });
}

export function StoreEntitlementsForm({
  tenantId,
  storeId,
  initialEntitlement,
  mercadoPagoReadiness,
  environment = FULLY_AVAILABLE_ENVIRONMENT,
}: {
  tenantId: string;
  storeId: string;
  initialEntitlement: AdminStoreEntitlementItem;
  mercadoPagoReadiness: MercadoPagoOperationalReadiness;
  environment?: EntitlementEnvironmentAvailability;
}) {
  const router = useRouter();
  const [form, setForm] = useState(initialEntitlement);
  const [saved, setSaved] = useState(initialEntitlement);
  const [feedback, setFeedback] = useState<{
    tone: 'success' | 'error';
    message: string;
    details?: string[];
  } | null>(null);
  const [isPending, startTransition] = useTransition();
  const isDirty = snapshot(form) !== snapshot(saved);
  const unavailable = unavailableEntitlementFields(environment);
  const blockedFields = expandUnavailableFields(unavailable);
  const currentPlan = detectStorePlan(form, unavailable);
  const environmentReason: Partial<Record<string, string | null>> = {
    onlinePaymentsEnabled: environment.onlinePayments.reason,
    consumerIdentityEnabled: environment.consumerIdentity.reason,
  };

  useEffect(() => {
    if (!isDirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [isDirty]);

  function applyPlan(key: StorePlanKey) {
    const { entitlement, skipped } = resolveStorePlanEntitlement(key, unavailable);
    setForm({ ...form, ...entitlement });
    setFeedback(
      skipped.length
        ? {
            tone: 'success',
            message: `Plano ${STORE_PLANS[key].label} aplicado sem o que não funciona neste ambiente. Revise e salve.`,
            details: skipped.map((field) => fieldLabel(field)),
          }
        : null,
    );
  }

  function setFeature(field: keyof StorePlanEntitlement, checked: boolean) {
    const next: AdminStoreEntitlementItem = { ...form, [field]: checked };
    // Desligar o recurso base desliga junto o que depende dele.
    if (!checked) {
      for (const dependent of expandUnavailableFields([field])) {
        if (
          dependent !== field &&
          typeof next[dependent as keyof AdminStoreEntitlementItem] === 'boolean'
        ) {
          (next as unknown as Record<string, boolean>)[dependent] = false;
        }
      }
    }
    setForm(next);
  }

  function planNote(key: StorePlanKey) {
    const { skipped } = resolveStorePlanEntitlement(key, unavailable);
    return skipped.length
      ? `Neste ambiente, sem: ${skipped.map((field) => fieldLabel(field)).join(', ')}.`
      : null;
  }

  function toggleLayout(value: LayoutTemplate) {
    const current = form.allowedLayoutTemplates;
    setForm({
      ...form,
      allowedLayoutTemplates: current.includes(value)
        ? current.filter((item) => item !== value)
        : [...current, value],
    });
  }

  function togglePreset(value: VisualPreset) {
    const current = form.allowedVisualPresets;
    setForm({
      ...form,
      allowedVisualPresets: current.includes(value)
        ? current.filter((item) => item !== value)
        : [...current, value],
    });
  }

  function save() {
    startTransition(async () => {
      const result = await updateStoreEntitlementAction(tenantId, storeId, form);
      if (!result.success) {
        const details = (result.error.details ?? []).flatMap((detail) =>
          typeof detail.message === 'string'
            ? [
                typeof detail.field === 'string' && detail.field
                  ? `${fieldLabel(detail.field)}: ${detail.message}`
                  : detail.message,
              ]
            : [],
        );
        setFeedback({ tone: 'error', message: result.error.message, details });
        return;
      }
      setSaved(form);
      setFeedback({ tone: 'success', message: 'Recursos e limites atualizados com auditoria.' });
      if (form.onlinePaymentsEnabled) {
        setFeedback({
          tone: 'success',
          message:
            mercadoPagoReadiness.rolloutEnabled && mercadoPagoReadiness.configurationReady
              ? 'Capacidade concedida. A loja já pode conectar a conta Mercado Pago.'
              : 'Capacidade concedida. O pagamento online continuará oculto até o rollout global estar pronto.',
        });
      }
      router.refresh();
    });
  }

  return (
    <section className="border-border bg-surface rounded-xl border p-5 shadow-sm">
      <div className="flex items-center gap-2">
        <SlidersHorizontal className="text-brand-600 h-5 w-5" aria-hidden="true" />
        <h3 className="text-text-primary text-lg font-semibold">Recursos e limites</h3>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <ChangeScopeBadge scope="immediate" />
        <span className="bg-surface-secondary text-text-primary rounded-full px-2.5 py-1 text-xs font-medium">
          Plano: {currentPlan ? STORE_PLANS[currentPlan].label : 'Personalizado'}
        </span>
      </div>
      <fieldset className="mt-4">
        <legend className="text-text-primary text-sm font-medium">Aplicar um plano</legend>
        <p className="text-text-secondary mt-1 text-xs">
          Preenche recursos e limites de uma vez. Você pode ajustar item a item antes de salvar.
        </p>
        <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
          {Object.values(STORE_PLANS).map((plan) => (
            <button
              key={plan.key}
              type="button"
              onClick={() => applyPlan(plan.key)}
              aria-pressed={currentPlan === plan.key}
              className={`min-h-11 rounded-lg border p-3 text-left text-sm transition-colors ${
                currentPlan === plan.key
                  ? 'border-brand-600 bg-brand-50'
                  : 'border-border hover:bg-surface-secondary'
              }`}
            >
              <span className="text-text-primary block font-semibold">{plan.label}</span>
              <span className="text-text-secondary mt-0.5 block text-xs">{plan.description}</span>
              {planNote(plan.key) ? (
                <span className="text-warning mt-1 block text-xs font-medium">
                  {planNote(plan.key)}
                </span>
              ) : null}
            </button>
          ))}
        </div>
      </fieldset>
      <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <label className="text-text-secondary grid gap-1 text-sm">
          Máximo de imagens
          <input
            type="number"
            min={1}
            max={1000}
            value={form.maxAssetCount}
            onChange={(event) => setForm({ ...form, maxAssetCount: Number(event.target.value) })}
            className="border-border min-h-11 rounded-md border px-3 py-2"
          />
        </label>
        <label className="text-text-secondary grid gap-1 text-sm">
          Armazenamento (MB)
          <input
            type="number"
            min={1}
            max={1024}
            value={Math.round(form.maxAssetStorageBytes / 1024 / 1024)}
            onChange={(event) =>
              setForm({ ...form, maxAssetStorageBytes: Number(event.target.value) * 1024 * 1024 })
            }
            className="border-border min-h-11 rounded-md border px-3 py-2"
          />
        </label>
        <label className="text-text-secondary grid gap-1 text-sm">
          Máximo de banners
          <input
            type="number"
            min={0}
            max={100}
            value={form.maxBanners}
            onChange={(event) => setForm({ ...form, maxBanners: Number(event.target.value) })}
            className="border-border min-h-11 rounded-md border px-3 py-2"
          />
        </label>
      </div>
      <fieldset className="mt-4">
        <legend className="text-text-primary text-sm font-medium">Layouts permitidos</legend>
        <div className="mt-2 flex flex-wrap gap-3">
          {LAYOUT_TEMPLATES.map((layout) => (
            <label
              key={layout}
              className="text-text-secondary flex min-h-11 items-center gap-2 text-xs"
            >
              <input
                type="checkbox"
                className="h-5 w-5"
                checked={form.allowedLayoutTemplates.includes(layout)}
                onChange={() => toggleLayout(layout)}
              />
              {LAYOUT_LABELS[layout]}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="mt-4">
        <legend className="text-text-primary text-sm font-medium">
          Estilos visuais permitidos
        </legend>
        <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {VISUAL_PRESETS.map((preset) => (
            <label
              key={preset}
              className="text-text-secondary flex min-h-11 items-center gap-2 text-xs"
            >
              <input
                type="checkbox"
                className="h-5 w-5"
                checked={form.allowedVisualPresets.includes(preset)}
                onChange={() => togglePreset(preset)}
              />
              {PRESET_LABELS[preset]}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
        {(
          [
            ['advancedTypographyEnabled', 'Tipografia avançada'],
            ['customDomainEnabled', 'Domínio personalizado'],
            ['platformBrandingRemovalEnabled', 'Remoção da marca PedidoLocal'],
            ['scheduledBannersEnabled', 'Banners agendados'],
          ] as const
        ).map(([key, label]) => (
          <label key={key} className="text-text-secondary flex min-h-11 items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="h-5 w-5"
              checked={form[key]}
              onChange={(event) => setForm({ ...form, [key]: event.target.checked })}
            />
            {label}
          </label>
        ))}
      </div>
      <fieldset className="border-border mt-5 border-t pt-5">
        <legend className="text-text-primary px-1 text-sm font-semibold">
          Recursos do estabelecimento
        </legend>
        <p className="text-text-secondary mt-1 max-w-3xl text-sm">
          Estes controles concedem capacidade à loja. Cupons, entrega por regiões, agendamento de
          pedidos e notificações ao cliente já estão incluídos em todos os planos.
        </p>
        <div className="divide-border mt-3 divide-y">
          {Object.values(STORE_FEATURE_DEFINITIONS).map((feature) => {
            const field = feature.entitlementField;
            const available = feature.implementationStatus === 'AVAILABLE';
            // Recursos ainda não implementados só aparecem se já estiverem ligados.
            if (!available && !form[field]) return null;
            const isOnlinePayment = feature.key === 'onlinePayments';
            const checked = form[field] === true;
            const base = FEATURE_BASE[field] ?? null;
            const missingBase = base !== null && form[base] !== true;
            const environmentBlocked = blockedFields.has(field) && !checked;
            const reason = environmentReason[field] ?? null;
            const reasonId = `entitlement-${feature.key}-reason`;
            return (
              <label key={feature.key} className="flex min-h-16 items-start gap-3 py-3">
                <input
                  type="checkbox"
                  className="mt-0.5 h-5 w-5 shrink-0"
                  checked={checked}
                  disabled={!checked && (environmentBlocked || missingBase)}
                  aria-describedby={environmentBlocked || missingBase ? reasonId : undefined}
                  onChange={(event) => setFeature(field, event.target.checked)}
                />
                <span className="min-w-0">
                  <span className="text-text-primary flex flex-wrap items-center gap-2 text-sm font-medium">
                    {feature.label}
                    <span
                      className={
                        available
                          ? 'bg-success-light text-success rounded-full px-2 py-0.5 text-xs'
                          : 'bg-surface-secondary text-text-secondary rounded-full px-2 py-0.5 text-xs'
                      }
                    >
                      {available ? 'Implementado' : 'Em breve'}
                    </span>
                    {isOnlinePayment ? (
                      <span
                        className={`${mercadoPagoReadiness.rolloutEnabled && mercadoPagoReadiness.configurationReady ? 'bg-success-light text-success' : 'bg-warning-light text-warning'} rounded-full px-2 py-0.5 text-xs`}
                      >
                        {mercadoPagoReadiness.rolloutEnabled &&
                        mercadoPagoReadiness.configurationReady
                          ? 'Rollout ativo'
                          : 'Rollout indisponível'}
                      </span>
                    ) : null}
                  </span>
                  <span className="text-text-secondary mt-0.5 block text-sm">
                    {feature.description}
                  </span>
                  {reason && blockedFields.has(field) ? (
                    <span
                      id={reasonId}
                      className="text-warning mt-2 flex max-w-2xl items-start gap-2 text-xs font-medium"
                    >
                      <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                      <span>
                        Indisponível neste ambiente: {reason}
                        {checked
                          ? ' A loja já tinha o recurso; ele volta a funcionar quando a integração for ligada.'
                          : ''}
                      </span>
                    </span>
                  ) : missingBase && !checked ? (
                    <span id={reasonId} className="text-text-secondary mt-2 block text-xs">
                      Ligue antes: {fieldLabel(base!)}.
                    </span>
                  ) : null}
                  {isOnlinePayment ? (
                    <span className="text-text-secondary mt-2 flex max-w-2xl items-start gap-2 text-xs">
                      <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                      <span>
                        {mercadoPagoReadiness.configurationReady
                          ? mercadoPagoReadiness.rolloutEnabled
                            ? `Configuração operacional pronta em ${mercadoPagoReadiness.environment === 'production' ? 'produção' : 'sandbox'}. Ao salvar, a opção aparecerá para o proprietário.`
                            : 'A capacidade pode ser concedida, mas a loja só verá a opção depois que o rollout global for ligado.'
                          : `Configuração incompleta no Worker (${mercadoPagoReadiness.configuredBindings} de ${mercadoPagoReadiness.requiredBindings} bindings presentes). A loja não verá a opção online.`}
                      </span>
                    </span>
                  ) : null}
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>
      <div className="mt-5 flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={isPending || !isDirty}
          onClick={save}
          className="bg-brand-600 hover:bg-brand-700 min-h-11 rounded-md px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
        >
          {isPending ? 'Salvando…' : 'Salvar recursos'}
        </button>
        {isDirty && !isPending ? (
          <>
            <span className="text-warning text-sm font-medium">Alterações não salvas</span>
            <button
              type="button"
              onClick={() => {
                setForm(saved);
                setFeedback(null);
              }}
              className="text-text-secondary hover:text-text-primary min-h-11 px-2 text-sm underline"
            >
              Descartar
            </button>
          </>
        ) : null}
      </div>
      {feedback && (
        <div
          role={feedback.tone === 'error' ? 'alert' : 'status'}
          className={`${feedback.tone === 'error' ? 'bg-error-light text-error' : 'bg-info-light text-info'} mt-3 rounded-md p-3 text-sm`}
        >
          <p>{feedback.message}</p>
          {feedback.details && feedback.details.length > 0 ? (
            <ul className="mt-1 list-disc pl-5">
              {feedback.details.map((detail) => (
                <li key={detail}>{detail}</li>
              ))}
            </ul>
          ) : null}
        </div>
      )}
    </section>
  );
}
