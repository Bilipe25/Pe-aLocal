import { ArrowUpRight, Plus } from 'lucide-react';

import { MERCHANT_BRAND_NAME } from '@/lib/brand/merchant-brand';
import { PageHeader } from '@/components/shared/page-header';
import { Badge } from '@/components/ui/badge';
import {
  savePlatformPlanAction,
  setSitePlanPriceAction,
  updateBillingSettingsAction,
} from '@/features/billing/admin-actions';
import { AutoPauseSwitch } from '@/features/billing/components/auto-pause-switch';
import {
  BillingActionButton,
  BillingForm,
  type BillingField,
} from '@/features/billing/components/billing-action-form';
import { formatPlanPrice } from '@/domain/billing/site-offer';
import { billingToday } from '@/domain/billing/invoice-dates';
import { formatBillingDay } from '@/domain/billing/store-billing-status';
import { PIX_KEY_KIND_LABELS } from '@/lib/brazil';
import { formatCurrency } from '@/lib/utils';
import { getPlatformBillingSettings } from '@/server/services/platform-billing-settings.service';

export const metadata = { title: 'Configurações' };

function moneyValue(cents: number) {
  return (cents / 100).toFixed(2).replace('.', ',');
}

function storeCount(count: number) {
  return `${count} ${count === 1 ? 'loja' : 'lojas'}`;
}

type Plan = Awaited<ReturnType<typeof getPlatformBillingSettings>>['plans'][number];

function planFields(plan?: Plan): BillingField[] {
  return [
    {
      name: 'name',
      label: 'Nome do plano',
      defaultValue: plan?.name,
      maxLength: 80,
      required: true,
    },
    {
      name: 'monthlyPriceCents',
      label: 'Valor por mês (R$)',
      type: 'money',
      hint: 'Sem valor, nenhuma fatura é gerada.',
      defaultValue: plan?.monthlyPriceCents == null ? '' : moneyValue(plan.monthlyPriceCents),
    },
    ...(plan && !plan.isDefault
      ? [
          {
            name: 'isActive',
            label: 'Disponível para novas escolhas',
            type: 'select' as const,
            defaultValue: plan.isActive ? 'yes' : 'no',
            options: [
              { value: 'yes', label: 'Sim' },
              { value: 'no', label: 'Não' },
            ],
          },
        ]
      : []),
  ];
}

export default async function AdminSettingsPage() {
  const { settings, sitePlans, plans, pausing } = await getPlatformBillingSettings();
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader
        title="Configurações"
        description={`Preços, teste grátis e Pix da mensalidade que as lojas pagam ao ${MERCHANT_BRAND_NAME}.`}
      />

      <section aria-labelledby="site-plans" className="bg-surface shadow-card rounded-xl p-5">
        <div className="flex items-center justify-between gap-3">
          <h2 id="site-plans" className="text-text-primary text-heading font-semibold">
            Planos do site
          </h2>
          <a
            href="/#precos"
            target="_blank"
            rel="noreferrer"
            className="text-brand-700 inline-flex min-h-11 items-center gap-1 text-sm font-semibold underline-offset-4 hover:underline"
          >
            Ver no site
            <ArrowUpRight className="size-4" aria-hidden="true" />
          </a>
        </div>
        <p className="text-text-secondary text-sm">
          O mesmo valor aparece no site, no cadastro e na fatura. As faturas já criadas não mudam.
        </p>
        <ul className="divide-border mt-3 divide-y">
          {sitePlans.map((plan) => (
            <li key={plan.key} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0 flex-1 basis-40">
                <div className="text-text-primary flex flex-wrap items-center gap-2 text-sm font-semibold">
                  {plan.label}
                  {plan.monthlyPriceCents === null ? (
                    <Badge variant="warning">Confirme o valor</Badge>
                  ) : null}
                </div>
                <p className="text-text-secondary text-sm">
                  {plan.monthlyPriceCents === null
                    ? `O site mostra ${formatPlanPrice(plan.advertisedPriceCents)}, mas a fatura só sai depois de salvar.`
                    : `${formatCurrency(plan.monthlyPriceCents)} por mês · ${storeCount(plan.stores)}`}
                </p>
              </div>
              <BillingActionButton
                label={plan.monthlyPriceCents === null ? 'Definir valor' : 'Editar'}
                size="sm"
                action={setSitePlanPriceAction.bind(null, plan.key)}
                submitLabel="Salvar valor"
                success="Valor salvo. O site já mostra o novo preço."
                fields={[
                  {
                    name: 'monthlyPriceCents',
                    label: `Valor do ${plan.label} por mês (R$)`,
                    type: 'money',
                    defaultValue: moneyValue(plan.advertisedPriceCents),
                    hint:
                      plan.stores > 0
                        ? `Muda o site agora e as próximas faturas de ${storeCount(plan.stores)}, menos as que têm valor combinado.`
                        : 'Muda o site agora e vale para quem escolher este plano.',
                    required: true,
                  },
                ]}
              />
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="plans" className="bg-surface shadow-card mt-4 rounded-xl p-5">
        <h2 id="plans" className="text-text-primary text-heading font-semibold">
          Outros planos
        </h2>
        <p className="text-text-secondary mt-1 text-sm">
          Não aparecem no site. O plano padrão vale para lojas com recursos personalizados.
        </p>
        <ul className="divide-border mt-3 divide-y">
          {plans.map((plan) => (
            <li key={plan.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <div className="text-text-primary flex flex-wrap items-center gap-2 text-sm font-semibold">
                  {plan.name}
                  {plan.isDefault ? <Badge variant="secondary">Padrão</Badge> : null}
                  {plan.isActive ? null : <Badge variant="outline">Indisponível</Badge>}
                </div>
                <p className="text-text-secondary text-sm">
                  {plan.monthlyPriceCents === null
                    ? 'Sem valor definido'
                    : `${formatCurrency(plan.monthlyPriceCents)} por mês`}
                  {' · '}
                  {storeCount(plan._count.subscriptions)}
                </p>
              </div>
              <BillingActionButton
                label={plan.monthlyPriceCents === null ? 'Definir valor' : 'Editar'}
                size="sm"
                action={savePlatformPlanAction.bind(null, plan.id)}
                submitLabel="Salvar plano"
                success="Plano salvo."
                fields={planFields(plan)}
              />
            </li>
          ))}
        </ul>
        <div className="mt-2 flex">
          <BillingActionButton
            label="Novo plano"
            icon={<Plus aria-hidden="true" />}
            variant="ghost"
            size="sm"
            action={savePlatformPlanAction.bind(null, null)}
            submitLabel="Criar plano"
            success="Plano criado."
            fields={planFields()}
          />
        </div>
      </section>

      <section aria-labelledby="payment" className="bg-surface shadow-card mt-4 rounded-xl p-5">
        <h2 id="payment" className="text-text-primary text-heading mb-3 font-semibold">
          Teste grátis, Pix e prazos
        </h2>
        <BillingForm
          label="Teste grátis, Pix e prazos"
          action={updateBillingSettingsAction}
          submitLabel="Salvar"
          success="Configurações salvas."
          fields={[
            {
              name: 'trialDays',
              label: 'Dias de teste grátis',
              type: 'number',
              defaultValue: String(settings.trialDays),
              min: '1',
              max: '365',
              hint: 'O site mostra este prazo. Vale para lojas novas: quem já está em teste não muda.',
              required: true,
            },
            {
              name: 'pixKeyType',
              label: 'Tipo da chave Pix',
              type: 'select',
              defaultValue: settings.pixKeyType ?? '',
              options: [
                { value: '', label: 'Sem chave' },
                ...Object.entries(PIX_KEY_KIND_LABELS).map(([value, label]) => ({ value, label })),
              ],
            },
            {
              name: 'pixKey',
              label: `Chave Pix do ${MERCHANT_BRAND_NAME}`,
              defaultValue: settings.pixKey ?? '',
              maxLength: 100,
              hint: 'É a chave que as lojas usam para pagar a mensalidade.',
            },
            {
              name: 'pixRecipientName',
              label: 'Nome do recebedor',
              defaultValue: settings.pixRecipientName ?? '',
              maxLength: 120,
              hint: 'Como aparece no banco de quem paga.',
            },
            {
              name: 'firstInvoiceDays',
              label: 'Dias para pagar a primeira fatura',
              type: 'number',
              defaultValue: String(settings.firstInvoiceDays),
              min: '0',
              max: '60',
              required: true,
            },
            {
              name: 'overdueDaysToPause',
              label: 'Dias de atraso até pausar a loja',
              type: 'number',
              defaultValue: String(settings.overdueDaysToPause),
              min: '1',
              max: '90',
              hint: settings.autoPauseEnabled
                ? 'O dia do vencimento não conta. Diminuir o prazo dá pelo menos 2 dias inteiros a todas.'
                : 'Só vale com a pausa automática ligada, logo abaixo.',
              required: true,
            },
          ]}
        />
        {settings.updatedBy ? (
          <p className="text-text-muted mt-4 text-xs">
            Última mudança por {settings.updatedBy.name} em{' '}
            {settings.updatedAt.toLocaleString('pt-BR', {
              dateStyle: 'short',
              timeStyle: 'short',
              timeZone: 'America/Sao_Paulo',
            })}
            .
          </p>
        ) : null}
      </section>

      <section aria-labelledby="auto-pause" className="bg-surface shadow-card mt-4 rounded-xl p-5">
        <div className="flex items-center justify-between gap-4">
          <h2 id="auto-pause" className="text-text-primary text-heading font-semibold">
            Pausa automática
          </h2>
          <AutoPauseSwitch
            enabled={settings.autoPauseEnabled}
            pausingOn={formatBillingDay(pausing.on, billingToday(new Date()))}
            pausingNames={pausing.names}
          />
        </div>
        <p className="text-text-secondary mt-1 text-sm">
          {settings.autoPauseEnabled && settings.autoPauseEnabledOn
            ? `Ligada. Com mais de ${settings.overdueDaysToPause} dias de atraso, a loja para de receber pedidos novos.`
            : 'Desligada. Nenhuma loja é pausada por atraso.'}
        </p>
      </section>
    </div>
  );
}
