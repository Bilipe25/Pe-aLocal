import { AlertTriangle, Info } from 'lucide-react';
import { notFound } from 'next/navigation';

import { PratocaLogo } from '@/components/brand/pratoca-logo';
import { PageHeader } from '@/components/shared/page-header';
import { Badge } from '@/components/ui/badge';
import { billingDayToDate, type BillingDay } from '@/domain/billing/invoice-dates';
import { formatBillingDay, invoiceTitle } from '@/domain/billing/store-billing-status';
import {
  BillingHelpLink,
  BillingRow,
  ownerInvoiceStatus,
} from '@/features/billing/components/owner-billing';
import {
  CopyPixKeyButton,
  ReportPaymentForm,
} from '@/features/billing/components/owner-invoice-actions';
import { loadStorePageData } from '@/features/stores/page-access';
import { formatCurrency } from '@/lib/utils';
import { NotFoundError } from '@/server/errors';
import { getOwnerInvoice } from '@/server/services/owner-billing.service';

export const metadata = { title: 'Fatura' };

function weekday(day: BillingDay) {
  return billingDayToDate(day)
    .toLocaleDateString('pt-BR', { weekday: 'long', timeZone: 'UTC' })
    .replace('-feira', '');
}

export default async function OwnerInvoicePage({
  params,
}: {
  params: Promise<{ invoiceId: string }>;
}) {
  const { invoiceId } = await params;
  const { today, storeName, invoice, paymentNotFound, pix } = await loadStorePageData(() =>
    getOwnerInvoice(invoiceId),
  ).catch((error: unknown) => {
    if (error instanceof NotFoundError) notFound();
    throw error;
  });
  const status = ownerInvoiceStatus(invoice, today);
  const open = invoice.status === 'PENDING' || invoice.status === 'IN_REVIEW';
  const title = invoiceTitle(invoice);

  return (
    <div className="max-w-xl space-y-4">
      <PageHeader title={title} description={storeName} backHref="/dashboard/plan" />

      {paymentNotFound ? (
        <div className="bg-warning-light text-warning flex gap-3 rounded-xl p-4 text-sm">
          <AlertTriangle className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
          <p>
            <strong className="block">Não encontramos seu pagamento</strong>
            <span className="text-text-primary">
              Confira no seu banco se o Pix foi para a chave certa. Se foi, mande o comprovante no
              WhatsApp.
              {invoice.extendedUntil && invoice.extendedUntil >= today
                ? ` Você tem até ${formatBillingDay(invoice.extendedUntil, today)} para resolver.`
                : ''}
            </span>
          </p>
        </div>
      ) : null}

      <section
        aria-label="Valor e vencimento"
        className="bg-surface shadow-card flex flex-col items-center rounded-xl p-5 text-center"
      >
        <PratocaLogo className="mb-4 h-7" />
        <Badge variant={status.variant}>{status.label}</Badge>
        <p className="font-display text-text-primary mt-2 text-5xl leading-tight font-semibold">
          {formatCurrency(invoice.amountCents)}
        </p>
        <p className="text-text-primary mt-1 text-sm">
          {invoice.status === 'PAID' && invoice.paidOn
            ? `Paga em ${formatBillingDay(invoice.paidOn, today)}`
            : invoice.status === 'CANCELLED'
              ? 'Não é preciso pagar.'
              : `${invoice.dueOn < today ? 'Venceu' : 'Vence'} em ${formatBillingDay(invoice.dueOn, today)}, ${weekday(invoice.dueOn)}`}
        </p>
        {invoice.status === 'PENDING' &&
        !paymentNotFound &&
        invoice.extendedUntil &&
        invoice.extendedUntil >= today ? (
          <p className="text-text-secondary mt-1 text-sm">
            Você tem prazo até {formatBillingDay(invoice.extendedUntil, today)}.
          </p>
        ) : null}
      </section>

      {invoice.status === 'IN_REVIEW' ? (
        <div role="status" className="bg-info-light text-info flex gap-3 rounded-xl p-4 text-sm">
          <Info className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
          <p>
            <strong className="block">Recebemos seu aviso</strong>
            Estamos conferindo o pagamento. Pode levar até 1 dia útil. Não precisa pagar de novo.
          </p>
        </div>
      ) : null}

      {invoice.status === 'PENDING' ? (
        <>
          <section aria-labelledby="pix" className="bg-surface shadow-card rounded-xl p-5">
            <h2 id="pix" className="text-text-primary text-base font-semibold">
              Pague com Pix
            </h2>
            {pix ? (
              <>
                <p className="text-text-secondary mt-1 text-sm">
                  Copie a chave, pague {formatCurrency(invoice.amountCents)} no app do seu banco e
                  volte aqui para avisar.
                </p>
                <div className="border-border-strong bg-surface-secondary mt-3 flex items-center justify-between gap-3 rounded-lg border border-dashed p-3">
                  <p className="min-w-0 text-sm">
                    <span className="text-text-secondary block">Chave Pix</span>
                    <span className="text-text-primary block font-semibold break-all select-all">
                      {pix.key}
                    </span>
                  </p>
                  <CopyPixKeyButton pixKey={pix.key} />
                </div>
                <dl className="mt-1">
                  <BillingRow label="Recebedor" value={pix.recipientName} />
                </dl>
              </>
            ) : (
              <p className="text-text-secondary mt-1 text-sm">
                A chave Pix não está disponível agora. Fale com a gente no WhatsApp para pagar.
              </p>
            )}
          </section>
          {pix ? <ReportPaymentForm invoiceId={invoice.id} /> : null}
        </>
      ) : null}

      {open ? <BillingHelpLink storeName={storeName} about={title.toLowerCase()} /> : null}
    </div>
  );
}
