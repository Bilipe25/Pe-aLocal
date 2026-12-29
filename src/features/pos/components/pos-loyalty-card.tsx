'use client';

import { Button } from '@/components/ui/button';
import { formatCurrency } from '@/lib/utils';
import type { findPosLoyaltyCustomer } from '@/server/services/pos-loyalty.service';
import type { CheckoutQuoteDto } from '@/types/storefront';

export type PosLoyaltyCustomer = NonNullable<Awaited<ReturnType<typeof findPosLoyaltyCustomer>>>;

/** Prêmio do cliente no balcão: usar, ver quanto saiu do total e tirar. */
export function PosLoyaltyCard({
  customer,
  selectedId,
  quote,
  loading,
  onSelect,
}: {
  customer: PosLoyaltyCustomer | null;
  selectedId: string | undefined;
  quote: CheckoutQuoteDto | undefined;
  loading: boolean;
  onSelect: (rewardId: string | undefined) => void;
}) {
  const benefitOf = (id: string) => quote?.loyaltyBenefits?.find((benefit) => benefit.id === id);

  if (selectedId) {
    const applied = quote?.appliedLoyaltyRewardId === selectedId;
    const benefit = benefitOf(selectedId);
    const refused = !applied && !loading && Boolean(quote);
    return (
      <Card tone={refused ? 'warning' : 'success'}>
        <Line
          title={
            applied
              ? `Prêmio${customer ? ` de ${customer.name}` : ''} aplicado`
              : refused
                ? 'O prêmio não entrou neste pedido'
                : 'Prêmio escolhido'
          }
          detail={
            applied
              ? `Menos ${formatCurrency(quote?.loyaltyDiscount ?? 0)} neste pedido`
              : refused
                ? (benefit?.reason ?? 'Ele não está mais disponível para este cliente.')
                : loading
                  ? 'Calculando…'
                  : 'Entra no total quando o pedido estiver montado.'
          }
        >
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            aria-label="Tirar o prêmio"
            onClick={() => onSelect(undefined)}
          >
            Tirar
          </Button>
        </Line>
      </Card>
    );
  }

  if (!customer?.rewards.length) return null;
  const { name, rewards } = customer;
  // Prêmios iguais viram um botão só: usa um por pedido, e o primeiro da lista vai antes.
  const rows = new Map<string, { id: string; terms: string; blocked: boolean }>();
  for (const reward of rewards) {
    const benefit = benefitOf(reward.id);
    const reason = benefit && !benefit.eligible ? benefit.reason : null;
    const terms = reward.validUntil ? `${reward.title} · até ${reward.validUntil}` : reward.title;
    const detail = reason ? `${terms}. ${reason}` : terms;
    if (!rows.has(detail)) rows.set(detail, { id: reward.id, terms, blocked: Boolean(reason) });
  }
  const heading = `${name} tem ${rewards.length > 1 ? `${rewards.length} prêmios` : 'um prêmio'}`;
  const several = rows.size > 1;
  return (
    <Card tone="success">
      {several ? <p className="font-semibold break-words">{heading}</p> : null}
      {[...rows].map(([detail, { id, terms, blocked }]) => (
        <Line key={id} title={several ? null : heading} detail={detail}>
          <Button
            type="button"
            className="min-h-11"
            aria-label={several ? `Usar prêmio: ${terms}` : undefined}
            disabled={blocked}
            onClick={() => onSelect(id)}
          >
            Usar prêmio
          </Button>
        </Line>
      ))}
    </Card>
  );
}

function Card({ tone, children }: { tone: 'success' | 'warning'; children: React.ReactNode }) {
  return (
    <div
      role="status"
      className={`mt-3 grid gap-3 rounded-xl p-3 ${
        tone === 'success' ? 'bg-success-light text-success' : 'bg-warning-light text-warning'
      }`}
    >
      {children}
    </div>
  );
}

function Line({
  title,
  detail,
  children,
}: {
  title: string | null;
  detail: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0 flex-1 basis-48 break-words">
        {title ? <p className="font-semibold">{title}</p> : null}
        <p className="text-sm">{detail}</p>
      </div>
      {children}
    </div>
  );
}
