import { CirclePause, ShoppingBag, Store } from 'lucide-react';
import Link from 'next/link';

import { MERCHANT_BRAND_NAME } from '@/lib/brand/merchant-brand';
import { Badge } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button';
import type { BillingDay } from '@/domain/billing/invoice-dates';
import {
  billingDaysBetween,
  formatBillingDay,
  invoiceTitle,
} from '@/domain/billing/store-billing-status';
import { BillingHelpLink, BillingRow } from '@/features/billing/components/owner-billing';
import { RefreshWhilePaused } from '@/features/billing/components/refresh-while-paused';
import { formatCurrency } from '@/lib/utils';
import type { OwnerInvoice } from '@/server/services/owner-billing.service';

/** Início do proprietário enquanto a loja está pausada por fatura atrasada. */
export function StorePausedScreen({
  storeName,
  invoice,
  today,
}: {
  storeName: string;
  invoice: OwnerInvoice;
  today: BillingDay;
}) {
  const title = invoiceTitle(invoice);
  const late = billingDaysBetween(invoice.dueOn, today);
  return (
    <div className="mx-auto max-w-xl space-y-4">
      <RefreshWhilePaused />
      <header>
        <span className="bg-error-light text-error flex size-16 items-center justify-center rounded-full">
          <CirclePause className="size-8" aria-hidden="true" />
        </span>
        <h1 className="font-display text-text-primary mt-4 text-3xl leading-tight font-semibold">
          Seu painel está pausado
        </h1>
        <p className="text-text-secondary mt-2 text-base wrap-anywhere">
          {invoice.periodKey ? `A ${title.replace(/^F/, 'f')}` : `A fatura “${title}”`} venceu há{' '}
          {late} {late === 1 ? 'dia' : 'dias'}. Pague para voltar a receber pedidos. Seus dados
          continuam guardados.
        </p>
      </header>

      <section aria-label={title} className="bg-surface shadow-card rounded-xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-text-primary min-w-0 text-base font-semibold wrap-anywhere">
            {title}
          </h2>
          <Badge variant="destructive">Atrasada</Badge>
        </div>
        <dl className="mt-1">
          <BillingRow label="Valor" value={formatCurrency(invoice.amountCents)} />
          <BillingRow label="Venceu em" value={formatBillingDay(invoice.dueOn, today)} />
        </dl>
      </section>

      <div className="space-y-3">
        <Link
          href={`/dashboard/plan/invoices/${invoice.id}`}
          className={buttonVariants({ size: 'lg', className: 'w-full' })}
        >
          Pagar com Pix
        </Link>
        <BillingHelpLink
          storeName={storeName}
          about="a pausa da minha loja"
          label={`Falar com o ${MERCHANT_BRAND_NAME}`}
        />
      </div>

      <div className="bg-surface-secondary flex gap-3 rounded-xl p-4 text-sm">
        <Store className="text-text-primary size-5 shrink-0" aria-hidden="true" />
        <p className="text-text-secondary">
          <strong className="text-text-primary block">O que seus clientes veem</strong>O cardápio
          continua no ar, com o aviso “Loja fechada no momento”.
        </p>
      </div>
      <div className="bg-surface-secondary flex gap-3 rounded-xl p-4 text-sm">
        <ShoppingBag className="text-text-primary size-5 shrink-0" aria-hidden="true" />
        <div className="text-text-secondary">
          <strong className="text-text-primary block">Pedidos já recebidos</strong>
          Você ainda pode terminar os que estavam abertos.
          <Link
            href="/dashboard/orders"
            className="text-brand-700 focus-visible:ring-brand-600 flex min-h-11 w-fit items-center rounded font-semibold underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:outline-none"
          >
            Ver pedidos
          </Link>
        </div>
      </div>
    </div>
  );
}
