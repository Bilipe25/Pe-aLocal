import { Plus } from 'lucide-react';

import { PageHeader } from '@/components/shared/page-header';
import { Badge } from '@/components/ui/badge';
import {
  savePlatformPlanAction,
  updateBillingSettingsAction,
} from '@/features/billing/admin-actions';
import { AutoPauseSwitch } from '@/features/billing/components/auto-pause-switch';
import {
  BillingActionButton,
  BillingForm,
  type BillingField,
} from '@/features/billing/components/billing-action-form';
import { billingToday } from '@/domain/billing/invoice-dates';
import { formatBillingDay } from '@/domain/billing/store-billing-status';
import { PIX_KEY_KIND_LABELS } from '@/lib/brazil';
import { formatCurrency } from '@/lib/utils';
import { getPlatformBillingSettings } from '@/server/services/platform-billing-settings.service';

export const metadata = { title: 'Configurações' };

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
      defaultValue:
        plan?.monthlyPriceCents == null
          ? ''
          : (plan.monthlyPriceCents / 100).toFixed(2).replace('.', ','),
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
  const { settings, plans, pausing } = await getPlatformBillingSettings();
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader
        title="Configurações"
        description="Planos, Pix e prazos da mensalidade que as lojas pagam ao PedidoLocal."
      />

      <section aria-labelledby="plans" className="bg-surface shadow-card rounded-xl p-5">
        <h2 id="plans" className="text-text-primary text-heading font-semibold">
          Planos
        </h2>
        <p className="text-text-secondary mt-1 text-sm">
          Mudar o valor vale para as próximas faturas. As já criadas não mudam.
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
                  {plan._count.subscriptions} {plan._count.subscriptions === 1 ? 'loja' : 'lojas'}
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
          Pix e prazos
        </h2>
        <BillingForm
          label="Pix e prazos"
          action={updateBillingSettingsAction}
          submitLabel="Salvar"
          success="Configurações salvas."
          fields={[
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
              label: 'Chave Pix do PedidoLocal',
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
              name: 'trialDays',
              label: 'Dias de teste grátis',
              type: 'number',
              defaultValue: String(settings.trialDays),
              min: '1',
              max: '365',
              hint: 'Vale para lojas novas.',
              required: true,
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
