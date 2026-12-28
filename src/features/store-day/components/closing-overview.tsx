'use client';

import { ArrowRight, Banknote, CalendarDays, Check, CreditCard, Plus, QrCode } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import type { MoneyForm } from '@/domain/store-day/summary';
import { addLocalDays } from '@/features/stores/availability';
import { formatCurrency } from '@/lib/utils';
import type { StoreDayView } from '@/types/store-day';

import {
  CLOSING,
  countHref,
  courierHref,
  dayHref,
  dayLabel,
  FORM_LABEL,
  momentLabel,
  plural,
  timeLabel,
} from '../presentation';
import { useStoreDay } from '../use-store-day';
import { CashMovementSheet } from './cash-movement-sheet';
import { OpeningFloat } from './opening-float';
import { Card, ClosingHeader, ClosingPage, Notice, OfflineNotice, SectionTitle } from './parts';

const FORMS = [
  { form: 'PIX', icon: QrCode },
  { form: 'CASH', icon: Banknote },
  { form: 'CARD', icon: CreditCard },
] as const satisfies readonly { form: MoneyForm; icon: typeof QrCode }[];

type Step = {
  key: string;
  title: string;
  detail: string;
  done?: boolean;
  link?: { href: string; label: string };
};

function stepsFor(view: StoreDayView, date?: string): Step[] {
  const { summary } = view;
  const { pending, timeZone } = summary;
  const steps: Step[] = [];
  if (pending.orders) {
    steps.push({
      key: 'orders',
      title: plural(pending.orders, 'pedido ainda aberto', 'pedidos ainda abertos'),
      detail:
        pending.orderNumbers.map((number) => `#${number}`).join(', ') +
        (pending.orders > pending.orderNumbers.length ? '…' : ''),
      link: {
        href:
          pending.orders === 1 && pending.orderId
            ? `/dashboard/orders?order=${pending.orderId}`
            : '/dashboard/orders',
        label: 'Ver',
      },
    });
  }
  if (view.usesTables && pending.tables) {
    steps.push({
      key: 'tables',
      title: plural(pending.tables, 'mesa ainda aberta', 'mesas ainda abertas'),
      detail: 'O que já foi pago está no total',
      link: { href: '/dashboard/dining-room', label: 'Ver' },
    });
  }
  if (pending.pixCount) {
    steps.push({
      key: 'pix',
      title: `${pending.pixCount} Pix para confirmar`,
      detail: `${formatCurrency(pending.pixCents)}, fora do total`,
      link: {
        href: pending.pixOrderId
          ? `/dashboard/orders?order=${pending.pixOrderId}`
          : '/dashboard/dining-room',
        label: 'Conferir',
      },
    });
  }
  if (view.usesCouriers) {
    for (const courier of summary.couriers) {
      if (courier.status === 'SETTLED') {
        steps.push({
          key: courier.shiftId,
          title: `Acerto de ${courier.name}`,
          detail: courier.settledAt
            ? `Confirmado às ${timeLabel(courier.settledAt, timeZone)}`
            : 'Confirmado',
          done: true,
          link: { href: courierHref(courier.shiftId), label: 'Ver' },
        });
      } else {
        steps.push({
          key: courier.shiftId,
          title: `Acertar com ${courier.name}`,
          detail: `${formatCurrency(courier.initialCents + courier.cashCents)} para entregar`,
          link: { href: courierHref(courier.shiftId), label: 'Acertar' },
        });
      }
    }
  }
  const open = steps.filter((step) => !step.done).length;
  steps.push({
    key: 'count',
    title: 'Contar o caixa',
    detail: open ? 'Dá para fechar mesmo com pendências' : 'Última etapa do fechamento',
    link: { href: countHref(date), label: 'Contar' },
  });
  return steps;
}

/** Tela 1: quanto entrou, em que forma e o que falta para fechar. */
export function ClosingOverview({
  storeId,
  initial,
  date,
}: {
  storeId: string;
  initial: StoreDayView;
  date?: string;
}) {
  const { view, offline, refresh } = useStoreDay(storeId, initial, date);
  const [moving, setMoving] = useState(false);
  const { summary, kind } = view;
  const { sales, receipts } = summary;
  const steps = stepsFor(view, date);

  return (
    <ClosingPage>
      <ClosingHeader
        title="Fechamento"
        subtitle={`${dayLabel(summary.date)} · desde ${momentLabel(summary.startsAt, summary.timeZone)}`}
        back={date ? CLOSING : undefined}
        action={
          <Button asChild variant="outline">
            <Link href={`${CLOSING}/days`}>
              <CalendarDays aria-hidden="true" /> Outros dias
            </Link>
          </Button>
        }
      />
      {offline ? <OfflineNotice onRetry={() => void refresh()} /> : null}
      {kind === 'PAST' ? (
        <Notice>
          Este dia ficou sem fechar. Conte o dinheiro que era dele e feche: o dia de hoje continua
          separado.
        </Notice>
      ) : null}
      {kind === 'NEXT' ? (
        <Notice tone="neutral">
          O dia anterior já foi fechado. As vendas novas entram em{' '}
          <strong>{dayLabel(summary.date)}</strong>, que só pode ser fechado quando começar.{' '}
          <Link
            href={dayHref(addLocalDays(summary.date, -1))}
            className="font-semibold underline underline-offset-2"
          >
            Ver o dia fechado
          </Link>
        </Notice>
      ) : null}
      {kind !== 'PAST'
        ? view.forgotten.map((forgotten) => (
            <Link
              key={forgotten}
              href={`${CLOSING}?date=${forgotten}`}
              className="bg-warning-light text-warning flex min-h-13 items-center justify-between gap-3 rounded-2xl px-4 py-2 font-semibold"
            >
              {dayLabel(forgotten)} ficou sem fechar
              <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
            </Link>
          ))
        : null}

      {view.salesHidden ? null : (
        <>
          <section
            aria-label="Total recebido"
            className="bg-garrafa-900 rounded-2xl px-4 py-4 text-white"
          >
            <p className="text-sm">Total recebido</p>
            <p className="mt-0.5 text-4xl font-bold tracking-tight">
              {formatCurrency(sales.totalCents)}
            </p>
            <p className="mt-1.5 text-sm">
              {summary.orderCount
                ? `${plural(summary.orderCount, 'pedido', 'pedidos')} · média de ${formatCurrency(summary.averageCents)}`
                : 'Nenhum pagamento confirmado até agora'}
            </p>
          </section>

          <Card label="Formas de pagamento">
            {FORMS.map(({ form, icon: Icon }) => {
              const value = sales.forms[form];
              const share = sales.totalCents > 0 ? Math.max(0, value / sales.totalCents) : 0;
              return (
                <div
                  key={form}
                  className="border-border flex items-center gap-4 border-b py-3.5 last:border-b-0"
                >
                  <Icon className="text-text-secondary size-5 shrink-0" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <p className="flex items-baseline justify-between gap-3">
                      <span>
                        {FORM_LABEL[form]}{' '}
                        <span className="text-text-secondary text-sm">· {receipts[form]}</span>
                      </span>
                      <span className="font-semibold">{formatCurrency(value)}</span>
                    </p>
                    <div
                      className="bg-surface-tertiary mt-2 h-1.5 overflow-hidden rounded-full"
                      aria-hidden="true"
                    >
                      <div
                        className="bg-success h-full rounded-full"
                        style={{ width: `${Math.min(100, share * 100)}%` }}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </Card>
          <FeesNote
            deliveryCents={summary.deliveryFeeCents}
            serviceCents={summary.serviceFeeCents}
          />
        </>
      )}

      {summary.openingCents === null ? (
        <OpeningFloat
          key={summary.date}
          storeId={storeId}
          date={summary.date}
          current={null}
          suggestedCents={view.suggestedOpeningCents}
          onSaved={refresh}
        />
      ) : null}

      {kind === 'NEXT' ? null : (
        <>
          <SectionTitle>Para fechar o dia</SectionTitle>
          <Card label="Para fechar o dia">
            <ol>
              {steps.map((step, index) => (
                <li
                  key={step.key}
                  className="border-border flex items-center gap-3 border-b py-3 last:border-b-0"
                >
                  {step.done ? (
                    <span className="bg-success flex size-8 shrink-0 items-center justify-center rounded-full text-white">
                      <Check className="size-4" aria-hidden="true" />
                      <span className="sr-only">Feito</span>
                    </span>
                  ) : (
                    <span
                      className="border-brand-500 text-brand-700 flex size-8 shrink-0 items-center justify-center rounded-full border-2 text-sm font-bold"
                      aria-hidden="true"
                    >
                      {index + 1}
                    </span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold wrap-anywhere">{step.title}</span>
                    <span className="text-text-secondary block text-sm">{step.detail}</span>
                  </span>
                  {step.link ? (
                    <Button
                      asChild
                      variant={
                        step.key === 'count' && !steps.some((s) => s !== step && !s.done)
                          ? 'default'
                          : step.done
                            ? 'ghost'
                            : 'outline'
                      }
                    >
                      <Link href={step.link.href} aria-label={`${step.link.label}: ${step.title}`}>
                        {step.link.label}
                      </Link>
                    </Button>
                  ) : null}
                </li>
              ))}
            </ol>
          </Card>
        </>
      )}

      <Button
        type="button"
        variant="outline"
        size="lg"
        className="w-full"
        onClick={() => setMoving(true)}
      >
        <Plus aria-hidden="true" /> Lançar retirada ou entrada
      </Button>
      <p className="text-text-secondary px-1 text-sm">
        {view.usesTables
          ? 'Conta o que foi pago neste dia, com a taxa de serviço das mesas.'
          : 'Conta o que foi pago neste dia.'}{' '}
        Por isso pode ser diferente das Vendas, que somam os pedidos feitos no dia. É um controle da
        loja, não um documento fiscal.
      </p>
      <CashMovementSheet
        storeId={storeId}
        date={date}
        open={moving}
        onOpenChange={setMoving}
        onSaved={() => void refresh()}
      />
    </ClosingPage>
  );
}

function FeesNote({
  deliveryCents,
  serviceCents,
}: {
  deliveryCents: number;
  serviceCents: number;
}) {
  const fees = [
    deliveryCents ? `${formatCurrency(deliveryCents)} de taxa de entrega` : null,
    serviceCents ? `${formatCurrency(serviceCents)} de taxa de serviço` : null,
  ].filter(Boolean);
  if (!fees.length) return null;
  return <p className="text-text-secondary px-1 text-sm">Já estão no total: {fees.join(' e ')}.</p>;
}
