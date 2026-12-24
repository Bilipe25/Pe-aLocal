import { ArrowLeft, CalendarPlus, Check, Info, MessageCircle, Plus, X } from 'lucide-react';
import Link from 'next/link';

import { Badge, type BadgeProps } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button';
import { addBillingDays, isInvoiceOverdue, type BillingDay } from '@/domain/billing/invoice-dates';
import {
  billingWhatsappMessage,
  formatBillingDay,
  invoiceTitle,
  storeBillingStatusLabel,
  type StoreBillingStatusKind,
} from '@/domain/billing/store-billing-status';
import {
  cancelInvoiceAction,
  createExtraInvoiceAction,
  exemptStoreAction,
  extendInvoiceAction,
  markInvoicePaidAction,
  rejectReportedPaymentAction,
  setStorePlanPriceAction,
  setStoreTrialAction,
  startStoreBillingAction,
  undoInvoicePaymentAction,
} from '@/features/billing/admin-actions';
import { BillingActionButton } from '@/features/billing/components/billing-action-form';
import { storeWhatsappUrl } from '@/lib/storefront/whatsapp';
import { formatCurrency } from '@/lib/utils';
import type { StoreBillingDetail } from '@/server/services/admin-billing.service';

const TIME_ZONE = 'America/Sao_Paulo';

export const STATUS_BADGE: Record<StoreBillingStatusKind, BadgeProps['variant']> = {
  REVIEW: 'info',
  OVERDUE: 'destructive',
  PENDING: 'secondary',
  TRIAL: 'highlight',
  CURRENT: 'success',
  EXEMPT: 'outline',
};

const EVENT_LABELS: Record<string, string> = {
  PAYMENT_REPORTED: 'Avisou que pagou',
  PAYMENT_CONFIRMED: 'Pagamento confirmado',
  PAYMENT_NOT_FOUND: 'Pagamento não encontrado',
  PAYMENT_UNDONE: 'Pagamento desfeito',
  INVOICE_CREATED: 'Fatura criada',
  INVOICE_EXTENDED: 'Prazo dado',
  INVOICE_CANCELLED: 'Fatura cancelada',
  SITUATION_CHANGED: 'Situação alterada',
  PRICE_CHANGED: 'Plano ou valor alterado',
  NOTICE_TRIAL_ENDING: 'Aviso: teste acabando',
  NOTICE_DUE_TODAY: 'Aviso: vence hoje',
  NOTICE_OVERDUE: 'Aviso: fatura atrasada',
  NOTICE_PAUSE_TOMORROW: 'Aviso: pausa amanhã',
  NOTICE_PAYMENT_NOT_FOUND: 'Aviso: pagamento não encontrado',
};

const SITUATION_LABELS = { EXEMPT: 'Isenta', TRIAL: 'Em teste', ACTIVE: 'Cobrada' } as const;

type Invoice = StoreBillingDetail['invoices'][number];

function dateTime(date: Date) {
  return new Intl.DateTimeFormat('pt-BR', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: TIME_ZONE,
  })
    .format(date)
    .replace('.', '');
}

function eventDetail(event: StoreBillingDetail['events'][number]) {
  const metadata = event.metadata as {
    reason?: unknown;
    to?: unknown;
    devices?: unknown;
  } | null;
  const situation =
    event.type === 'SITUATION_CHANGED' && typeof metadata?.to === 'string'
      ? SITUATION_LABELS[metadata.to as keyof typeof SITUATION_LABELS]
      : null;
  return [
    situation,
    event.invoice ? invoiceTitle(event.invoice) : null,
    typeof metadata?.reason === 'string' ? metadata.reason : null,
    metadata?.devices === 0 ? 'nenhum celular com avisos ligados' : null,
    event.actor?.name ?? 'Automático',
  ]
    .filter(Boolean)
    .join(' · ');
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="border-border flex items-baseline justify-between gap-4 border-b py-2.5 last:border-b-0">
      <dt className="text-text-secondary text-sm">{label}</dt>
      <dd className="text-text-primary text-right text-sm font-semibold">{value}</dd>
    </div>
  );
}

function OpenInvoice({ invoice, today }: { invoice: Invoice; today: BillingDay }) {
  const inReview = invoice.status === 'IN_REVIEW';
  const overdue = isInvoiceOverdue(invoice, today);
  return (
    <section aria-label={invoiceTitle(invoice)} className="border-border border-t pt-4">
      {inReview && invoice.reportedAt ? (
        <div className="bg-info-light text-info mb-3 flex gap-3 rounded-lg p-3 text-sm">
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <p>
            <strong className="block">Avisou que pagou</strong>
            {dateTime(invoice.reportedAt)}. Confira no seu banco antes de confirmar.
          </p>
        </div>
      ) : null}
      <dl>
        <Row label="Fatura" value={invoiceTitle(invoice).replace(/^Fatura de /, '')} />
        <Row label="Valor" value={formatCurrency(invoice.amountCents)} />
        <Row
          label={overdue || invoice.dueOn < today ? 'Venceu em' : 'Vence em'}
          value={formatBillingDay(invoice.dueOn, today)}
        />
        {invoice.extendedUntil && !inReview ? (
          <Row label="Prazo até" value={formatBillingDay(invoice.extendedUntil, today)} />
        ) : null}
      </dl>
      <div className="mt-3 flex flex-wrap gap-2">
        <BillingActionButton
          label="Marcar como paga"
          icon={<Check aria-hidden="true" />}
          variant={inReview ? 'default' : 'outline'}
          className="w-full"
          action={markInvoicePaidAction.bind(null, invoice.id)}
          submitLabel="Confirmar pagamento"
          success="Pagamento confirmado."
          fields={[
            {
              name: 'paidOn',
              label: 'Dia do pagamento',
              type: 'date',
              defaultValue: today,
              max: today,
              required: true,
            },
            {
              name: 'paymentMethod',
              label: 'Forma',
              type: 'select',
              defaultValue: 'PIX_MANUAL',
              options: [
                { value: 'PIX_MANUAL', label: 'Pix' },
                { value: 'OTHER', label: 'Outra forma' },
              ],
            },
          ]}
        />
        {inReview ? (
          <BillingActionButton
            label="Não encontrei o pagamento"
            className="w-full"
            action={rejectReportedPaymentAction.bind(null, invoice.id)}
            submitLabel="Voltar para pendente"
            success="A fatura voltou para pendente."
            description="A fatura volta para pendente e a loja ganha pelo menos 2 dias inteiros para pagar."
          />
        ) : (
          <BillingActionButton
            label="Dar prazo"
            icon={<CalendarPlus aria-hidden="true" />}
            className="flex-1"
            action={extendInvoiceAction.bind(null, invoice.id)}
            submitLabel="Dar prazo"
            success="Prazo salvo."
            description="A loja não é pausada por esta fatura até o fim do dia escolhido. O vencimento não muda."
            fields={[
              { name: 'until', label: 'Prazo até', type: 'date', min: today, required: true },
            ]}
          />
        )}
        <BillingActionButton
          label="Cancelar fatura"
          icon={<X aria-hidden="true" />}
          variant="ghost"
          className="flex-1"
          destructive
          action={cancelInvoiceAction.bind(null, invoice.id)}
          submitLabel="Cancelar fatura"
          success="Fatura cancelada."
          description="A loja deixa de dever este valor. Uma mensal cancelada não é gerada de novo."
          fields={[{ name: 'reason', label: 'Motivo', maxLength: 200, required: true }]}
        />
      </div>
    </section>
  );
}

function ClosedInvoice({ invoice, today }: { invoice: Invoice; today: BillingDay }) {
  const paid = invoice.status === 'PAID';
  return (
    <li className="border-border flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b py-3 last:border-b-0">
      <div className="min-w-0">
        <p className="text-text-primary text-sm font-semibold wrap-anywhere">
          {invoiceTitle(invoice)}
        </p>
        <p className="text-text-secondary text-sm">
          {formatCurrency(invoice.amountCents)} ·{' '}
          {paid && invoice.paidOn
            ? `paga em ${formatBillingDay(invoice.paidOn, today)}${
                invoice.confirmedBy ? `, por ${invoice.confirmedBy.name}` : ''
              }`
            : 'cancelada'}
        </p>
      </div>
      {paid && !invoice.externalPaymentId ? (
        <BillingActionButton
          label="Desfazer"
          variant="ghost"
          size="sm"
          action={undoInvoicePaymentAction.bind(null, invoice.id)}
          submitLabel="Desfazer pagamento"
          success="Pagamento desfeito."
          description="Use se marcou como paga por engano. A loja ganha pelo menos 2 dias inteiros antes de qualquer pausa."
          fields={[{ name: 'reason', label: 'Motivo', maxLength: 200, required: true }]}
        />
      ) : null}
    </li>
  );
}

function SituationSection({ detail }: { detail: StoreBillingDetail }) {
  const { scope, situation, today } = detail;
  const openCount = detail.invoices.filter(
    ({ status }) => status === 'PENDING' || status === 'IN_REVIEW',
  ).length;
  const firstDay = [today, detail.guaranteedUntil, detail.trialEndsOn].reduce<BillingDay>(
    (max, day) => (day && day > max ? day : max),
    today,
  );
  return (
    <section aria-labelledby="billing-situation" className="border-border border-t pt-4">
      <h3 id="billing-situation" className="text-text-primary text-sm font-semibold">
        Situação da loja
      </h3>
      <dl className="mt-1">
        <Row label="Cobrança" value={SITUATION_LABELS[situation]} />
        {situation === 'TRIAL' && detail.trialEndsOn ? (
          <Row label="Teste até" value={formatBillingDay(detail.trialEndsOn, today)} />
        ) : null}
        {situation === 'EXEMPT' && detail.guaranteedUntil ? (
          <Row label="Já garantido até" value={formatBillingDay(detail.guaranteedUntil, today)} />
        ) : null}
        {detail.nextDueOn ? (
          <Row label="Próximo vencimento" value={formatBillingDay(detail.nextDueOn, today)} />
        ) : null}
        {detail.pauseStartsOn ? (
          <Row
            label={detail.pauseStartsOn <= today ? 'Pausada desde' : 'Pausa em'}
            value={formatBillingDay(detail.pauseStartsOn, today)}
          />
        ) : null}
        {situation !== 'EXEMPT' || detail.planName ? (
          <Row
            label={detail.planName ? `Plano ${detail.planName}` : 'Plano'}
            value={
              detail.priceCents === null
                ? 'Sem valor'
                : `${formatCurrency(detail.priceCents)}/mês${
                    detail.agreedPriceCents === null ? '' : ' (combinado)'
                  }`
            }
          />
        ) : null}
      </dl>
      <div className="mt-3 flex flex-wrap gap-2">
        {situation !== 'ACTIVE' ? (
          <BillingActionButton
            label={situation === 'TRIAL' ? 'Prolongar teste' : 'Colocar em teste'}
            size="sm"
            action={setStoreTrialAction.bind(null, scope)}
            submitLabel="Salvar"
            success="Teste salvo."
            description="O primeiro vencimento acompanha o fim do teste."
            fields={[
              {
                name: 'trialEndsOn',
                label: 'Teste até',
                type: 'date',
                min: firstDay,
                defaultValue: firstDay,
                required: true,
              },
            ]}
          />
        ) : null}
        {situation !== 'ACTIVE' ? (
          <BillingActionButton
            label="Começar a cobrar"
            size="sm"
            action={startStoreBillingAction.bind(null, scope)}
            submitLabel="Começar a cobrar"
            success="Cobrança iniciada."
            description="A loja sai do teste ou da isenção. As próximas faturas vencem sempre no mesmo dia."
            fields={[
              {
                name: 'nextDueOn',
                label: 'Primeiro vencimento',
                type: 'date',
                min: firstDay,
                defaultValue: addBillingDays(firstDay, 3),
                required: true,
              },
            ]}
          />
        ) : null}
        <BillingActionButton
          label="Plano e valor"
          size="sm"
          action={setStorePlanPriceAction.bind(null, scope)}
          submitLabel="Salvar"
          success="Plano e valor salvos."
          description="Vale para as próximas faturas. As já criadas não mudam."
          fields={[
            {
              name: 'planId',
              label: 'Plano',
              type: 'select',
              defaultValue: detail.planId ?? detail.plans[0]?.id,
              options: detail.plans.map((plan) => ({
                value: plan.id,
                label: `${plan.name} (${
                  plan.monthlyPriceCents === null
                    ? 'sem valor'
                    : formatCurrency(plan.monthlyPriceCents)
                })`,
              })),
            },
            {
              name: 'agreedPriceCents',
              label: 'Valor combinado (opcional)',
              type: 'money',
              hint: 'Vazio usa o valor do plano.',
              defaultValue:
                detail.agreedPriceCents === null
                  ? ''
                  : (detail.agreedPriceCents / 100).toFixed(2).replace('.', ','),
            },
          ]}
        />
        <BillingActionButton
          label="Nova fatura avulsa"
          icon={<Plus aria-hidden="true" />}
          size="sm"
          action={createExtraInvoiceAction.bind(null, scope)}
          submitLabel="Criar fatura"
          success="Fatura criada."
          fields={[
            { name: 'description', label: 'Do que é', maxLength: 200, required: true },
            { name: 'amountCents', label: 'Valor (R$)', type: 'money', required: true },
            {
              name: 'dueOn',
              label: 'Vencimento',
              type: 'date',
              min: today,
              defaultValue: addBillingDays(today, 7),
              required: true,
            },
          ]}
        />
        {situation !== 'EXEMPT' ? (
          <BillingActionButton
            label="Isentar"
            size="sm"
            variant="ghost"
            action={exemptStoreAction.bind(null, scope)}
            submitLabel="Isentar loja"
            success="Loja isenta."
            description={`A loja não recebe novas mensalidades e nunca é pausada por falta de pagamento.${
              openCount > 0
                ? ` ${openCount === 1 ? 'A fatura em aberto continua' : 'As faturas em aberto continuam'}: cancele se não quiser receber.`
                : ''
            }`}
          />
        ) : null}
      </div>
    </section>
  );
}

export function StoreBillingPanel({
  detail,
  backHref,
}: {
  detail: StoreBillingDetail;
  backHref: string;
}) {
  const { today, status } = detail;
  const open = detail.invoices
    .filter((invoice) => invoice.status === 'IN_REVIEW' || invoice.status === 'PENDING')
    .sort(
      (a, b) =>
        Number(b.status === 'IN_REVIEW') - Number(a.status === 'IN_REVIEW') ||
        a.dueOn.localeCompare(b.dueOn),
    );
  const closed = detail.invoices.filter((invoice) => !open.includes(invoice));
  const current = open.find((invoice) => invoice.id === status.invoiceId);
  const whatsapp = storeWhatsappUrl(
    detail.phone,
    billingWhatsappMessage({
      storeName: detail.name,
      status,
      amount: current ? formatCurrency(current.amountCents) : null,
      today,
    }),
  );

  return (
    <aside
      aria-labelledby="billing-store-name"
      className="bg-surface shadow-card min-w-0 space-y-4 rounded-xl p-4 sm:p-5"
    >
      <div className="flex items-start gap-3">
        <Link
          href={backHref}
          aria-label="Voltar para a lista"
          className={buttonVariants({ variant: 'ghost', size: 'icon', className: '-ml-2' })}
        >
          <ArrowLeft className="lg:hidden" aria-hidden="true" />
          <X className="hidden lg:block" aria-hidden="true" />
        </Link>
        <div className="min-w-0 flex-1">
          <h2
            id="billing-store-name"
            className="text-text-primary text-heading font-semibold wrap-anywhere"
          >
            {detail.name}
          </h2>
          <p className="text-text-secondary text-sm">
            Cliente desde{' '}
            {detail.createdAt.toLocaleDateString('pt-BR', {
              day: 'numeric',
              month: 'short',
              year: 'numeric',
              timeZone: TIME_ZONE,
            })}
          </p>
          <Badge variant={STATUS_BADGE[status.kind]} className="mt-1.5">
            {storeBillingStatusLabel(status)}
          </Badge>
        </div>
      </div>

      {whatsapp ? (
        <a
          href={whatsapp}
          target="_blank"
          rel="noopener noreferrer"
          className={buttonVariants({ variant: 'outline', className: 'w-full' })}
        >
          <MessageCircle aria-hidden="true" /> Falar no WhatsApp
          <span className="sr-only"> (abre em nova aba)</span>
        </a>
      ) : (
        <p className="text-text-muted text-sm">A loja não tem WhatsApp válido cadastrado.</p>
      )}

      {open.map((invoice) => (
        <OpenInvoice key={invoice.id} invoice={invoice} today={today} />
      ))}
      <SituationSection detail={detail} />

      {closed.length > 0 ? (
        <section aria-labelledby="billing-closed" className="border-border border-t pt-4">
          <h3 id="billing-closed" className="text-text-primary text-sm font-semibold">
            Faturas encerradas
          </h3>
          <ul>
            {closed.map((invoice) => (
              <ClosedInvoice key={invoice.id} invoice={invoice} today={today} />
            ))}
          </ul>
        </section>
      ) : null}

      <section aria-labelledby="billing-history" className="border-border border-t pt-4">
        <h3 id="billing-history" className="text-text-primary text-sm font-semibold">
          Histórico
        </h3>
        {detail.events.length > 0 ? (
          <ul className="mt-2 space-y-2.5">
            {detail.events.map((event) => (
              <li key={event.id} className="flex items-baseline justify-between gap-4 text-sm">
                <span className="min-w-0 wrap-anywhere">
                  <span className="text-text-primary block">
                    {EVENT_LABELS[event.type] ?? event.type}
                  </span>
                  <span className="text-text-muted block text-xs">{eventDetail(event)}</span>
                </span>
                <time
                  dateTime={event.createdAt.toISOString()}
                  className="text-text-secondary shrink-0 text-xs"
                >
                  {dateTime(event.createdAt)}
                </time>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-text-secondary mt-1 text-sm">Nada registrado ainda.</p>
        )}
      </section>
    </aside>
  );
}
