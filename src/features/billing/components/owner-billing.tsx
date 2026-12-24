import { ChevronRight, MessageCircle, ShieldCheck } from 'lucide-react';
import Link from 'next/link';

import { Badge, type BadgeProps } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button';
import { MARKETING_WHATSAPP_NUMBER } from '@/content/marketing';
import { isInvoiceOverdue, type BillingDay } from '@/domain/billing/invoice-dates';
import {
  billingDaysBetween,
  formatBillingDay,
  invoiceTitle,
} from '@/domain/billing/store-billing-status';
import { storeWhatsappUrl } from '@/lib/storefront/whatsapp';
import { formatCurrency } from '@/lib/utils';
import type { OwnerBilling, OwnerInvoice } from '@/server/services/owner-billing.service';

const cardClass = 'bg-surface shadow-card rounded-xl p-5';

function countDays(days: number) {
  return `${days} ${days === 1 ? 'dia' : 'dias'}`;
}

export function ownerInvoiceStatus(
  invoice: Pick<OwnerInvoice, 'status' | 'dueOn'>,
  today: BillingDay,
): { label: string; variant: BadgeProps['variant'] } {
  if (invoice.status === 'PAID') return { label: 'Paga', variant: 'success' };
  if (invoice.status === 'CANCELLED') return { label: 'Cancelada', variant: 'outline' };
  if (invoice.status === 'IN_REVIEW') return { label: 'Em conferência', variant: 'info' };
  if (isInvoiceOverdue(invoice, today)) {
    return {
      label: `Atrasada ${countDays(billingDaysBetween(invoice.dueOn, today))}`,
      variant: 'destructive',
    };
  }
  return { label: 'Pendente', variant: 'highlight' };
}

export function BillingRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="border-border flex items-baseline justify-between gap-4 border-b py-3 last:border-b-0 last:pb-0">
      <dt className="text-text-secondary text-sm">{label}</dt>
      <dd className="text-text-primary min-w-0 text-right text-sm font-semibold wrap-anywhere">
        {value}
      </dd>
    </div>
  );
}

export function BillingHelpLink({
  storeName,
  about,
  label = 'Tirar dúvida no WhatsApp',
}: {
  storeName: string;
  about: string;
  label?: string;
}) {
  const href = storeWhatsappUrl(
    MARKETING_WHATSAPP_NUMBER,
    `Olá! Sou da loja ${storeName} e tenho uma dúvida sobre ${about}.`,
  );
  if (!href) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={buttonVariants({ variant: 'outline', size: 'lg', className: 'w-full' })}
    >
      <MessageCircle aria-hidden="true" /> {label}
      <span className="sr-only"> (abre em nova aba)</span>
    </a>
  );
}

function TrialCard({ billing, endsOn }: { billing: OwnerBilling; endsOn: BillingDay }) {
  const { today, trialStartsOn } = billing;
  const left = billingDaysBetween(today, endsOn);
  const total = trialStartsOn ? billingDaysBetween(trialStartsOn, endsOn) : 0;
  const used = total > 0 ? Math.min(100, Math.max(0, ((total - left) / total) * 100)) : null;
  const headline =
    left < 0
      ? 'O teste terminou'
      : left === 0
        ? 'Termina hoje'
        : `${left === 1 ? 'Falta' : 'Faltam'} ${countDays(left)}`;
  return (
    <section aria-labelledby="trial" className={cardClass}>
      <div className="flex items-center justify-between gap-3">
        <h2 id="trial" className="text-text-primary text-base font-semibold">
          Teste grátis
        </h2>
        {left >= 0 ? <Badge variant="success">Ativo</Badge> : null}
      </div>
      <p className="font-display text-text-primary mt-2 text-4xl leading-tight font-semibold">
        {headline}
      </p>
      {used !== null ? (
        <div aria-hidden="true" className="bg-success-light mt-4 h-2 overflow-hidden rounded-full">
          <div className="bg-success h-full rounded-full" style={{ width: `${used}%` }} />
        </div>
      ) : null}
      <p className="text-text-secondary mt-2 flex flex-wrap justify-between gap-x-2 text-xs sm:text-sm">
        {trialStartsOn ? <span>Começou em {formatBillingDay(trialStartsOn, today)}</span> : null}
        <span>
          {left < 0 ? 'Terminou' : 'Termina'} em {formatBillingDay(endsOn, today)}
        </span>
      </p>
    </section>
  );
}

function OpenInvoiceCard({ invoice, today }: { invoice: OwnerInvoice; today: BillingDay }) {
  const status = ownerInvoiceStatus(invoice, today);
  const pending = invoice.status === 'PENDING';
  return (
    <section aria-label={invoiceTitle(invoice)} className={cardClass}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-text-primary min-w-0 text-base font-semibold wrap-anywhere">
          {invoiceTitle(invoice)}
        </h2>
        <Badge variant={status.variant}>{status.label}</Badge>
      </div>
      <p className="font-display text-text-primary mt-2 text-4xl leading-tight font-semibold">
        {formatCurrency(invoice.amountCents)}
      </p>
      <p className="text-text-secondary mt-1 text-sm">
        {pending
          ? `${invoice.dueOn < today ? 'Venceu' : 'Vence'} em ${formatBillingDay(invoice.dueOn, today)}`
          : 'Recebemos seu aviso e estamos conferindo o pagamento.'}
      </p>
      <Link
        href={`/dashboard/plan/invoices/${invoice.id}`}
        className={buttonVariants({
          variant: pending ? 'default' : 'outline',
          size: 'lg',
          className: 'mt-4 w-full',
        })}
      >
        {pending ? 'Ver fatura e pagar' : 'Ver fatura'}
      </Link>
    </section>
  );
}

function InvoiceHistory({ billing }: { billing: OwnerBilling }) {
  const closed = billing.invoices.filter(
    ({ status }) => status === 'PAID' || status === 'CANCELLED',
  );
  const hasOpen = closed.length < billing.invoices.length;
  if (closed.length === 0 && (hasOpen || !billing.nextInvoiceOn)) return null;
  return (
    <section aria-labelledby="invoices">
      <h2 id="invoices" className="text-text-primary mb-2 text-base font-semibold">
        {hasOpen ? 'Faturas anteriores' : 'Faturas'}
      </h2>
      {closed.length === 0 ? (
        <p className={`${cardClass} text-text-secondary text-center text-sm`}>
          {billing.nextInvoiceOn! > billing.today
            ? `A primeira fatura aparece aqui em ${formatBillingDay(billing.nextInvoiceOn!, billing.today)}.`
            : 'A primeira fatura aparece aqui em breve.'}
        </p>
      ) : (
        <ul className="bg-surface shadow-card divide-border divide-y overflow-hidden rounded-xl">
          {closed.map((invoice) => {
            const status = ownerInvoiceStatus(invoice, billing.today);
            return (
              <li key={invoice.id}>
                <Link
                  href={`/dashboard/plan/invoices/${invoice.id}`}
                  className="hover:bg-surface-secondary focus-visible:ring-brand-600 flex items-center gap-3 px-5 py-3.5 focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset"
                >
                  <span className="min-w-0 flex-1">
                    <span className="text-text-primary block text-sm font-semibold wrap-anywhere">
                      {invoiceTitle(invoice)}
                    </span>
                    <span className="text-text-secondary block text-sm">
                      {formatCurrency(invoice.amountCents)}
                      {invoice.paidOn
                        ? ` · paga em ${formatBillingDay(invoice.paidOn, billing.today)}`
                        : ''}
                    </span>
                  </span>
                  <Badge variant={status.variant}>{status.label}</Badge>
                  <ChevronRight className="text-text-muted size-4 shrink-0" aria-hidden="true" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** Cobrança do PedidoLocal vista pelo dono, em "Plano e cobrança". */
export function OwnerBillingSections({ billing }: { billing: OwnerBilling }) {
  const { today, situation, trialEndsOn, nextDueOn, priceCents } = billing;
  const open = billing.invoices
    .filter(({ status }) => status === 'PENDING' || status === 'IN_REVIEW')
    .sort((a, b) => a.dueOn.localeCompare(b.dueOn));
  const inTrial = situation === 'TRIAL' && trialEndsOn !== null;

  return (
    <div className="space-y-4">
      {open.map((invoice) => (
        <OpenInvoiceCard key={invoice.id} invoice={invoice} today={today} />
      ))}
      {inTrial ? <TrialCard billing={billing} endsOn={trialEndsOn} /> : null}

      {situation === 'EXEMPT' ? (
        open.length === 0 ? (
          <section aria-labelledby="exempt" className={cardClass}>
            <h2 id="exempt" className="text-text-primary text-base font-semibold">
              Sem cobrança no momento
            </h2>
            <p className="text-text-secondary mt-1 text-sm">
              Não há nada para pagar.
              {billing.guaranteedUntil
                ? ` Seu período já garantido vai até ${formatBillingDay(billing.guaranteedUntil, today)}.`
                : ''}
            </p>
          </section>
        ) : null
      ) : (
        <section aria-labelledby="next-billing" className={cardClass}>
          <h2 id="next-billing" className="text-text-primary text-base font-semibold">
            {inTrial ? 'Depois do teste' : 'Mensalidade'}
          </h2>
          <dl className="mt-1">
            {billing.planName ? <BillingRow label="Plano" value={billing.planName} /> : null}
            <BillingRow
              label="Valor"
              value={
                priceCents === null ? 'Ainda não definido' : `${formatCurrency(priceCents)} por mês`
              }
            />
            {nextDueOn ? (
              <BillingRow
                label={inTrial ? 'Primeira fatura vence em' : 'Próxima fatura vence em'}
                value={formatBillingDay(nextDueOn, today)}
              />
            ) : null}
            <BillingRow label="Pagamento" value="Pix" />
          </dl>
        </section>
      )}

      {inTrial && trialEndsOn >= today ? (
        <div className="bg-success-light text-success flex gap-3 rounded-xl p-5 text-sm">
          <ShieldCheck className="size-5 shrink-0" aria-hidden="true" />
          <p>
            <strong className="block">Nada é cobrado durante o teste</strong>
            Avisamos 5 dias antes de acabar. Se não quiser continuar, é só não pagar.
          </p>
        </div>
      ) : null}

      <InvoiceHistory billing={billing} />
      <BillingHelpLink storeName={billing.storeName} about="meu plano e a cobrança" />
    </div>
  );
}
