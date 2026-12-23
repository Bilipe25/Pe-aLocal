import { ChevronDown, ReceiptText } from 'lucide-react';
import Link from 'next/link';

import { freeDeliveryAmount, summarizeAdjustments } from '@/lib/checkout/adjustment-summary';
import { cn, formatCurrency } from '@/lib/utils';
import type { CartItem } from '@/stores/cart-store';
import type { CheckoutQuoteDto } from '@/types/storefront';

export function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} className="text-error mt-1 text-sm" role="alert">
      {message}
    </p>
  );
}

type LoyaltyBenefit = NonNullable<CheckoutQuoteDto['loyaltyBenefits']>[number];

function LoyaltyBenefitOption({
  benefit,
  selected,
  couponActive,
  storeSlug,
  onSelect,
}: {
  benefit: LoyaltyBenefit;
  selected: boolean;
  couponActive: boolean;
  storeSlug: string;
  onSelect: (rewardId: string) => void;
}) {
  const disabled = !benefit.eligible || couponActive;
  const reasonId = `loyalty-benefit-${benefit.id}-reason`;
  const describedBy = [couponActive ? 'loyalty-coupon-conflict' : null, reasonId]
    .filter(Boolean)
    .join(' ');
  return (
    <div
      className={cn('border-tinta/10 bg-papel rounded-xl border', disabled ? 'opacity-75' : null)}
    >
      <label
        className={cn(
          'flex min-h-14 items-start gap-3 p-3',
          disabled ? 'cursor-not-allowed' : 'cursor-pointer',
        )}
      >
        <input
          type="radio"
          name="loyalty-benefit"
          value={benefit.id}
          className="accent-pimenta mt-1 h-5 w-5 shrink-0"
          checked={selected}
          disabled={disabled}
          aria-describedby={describedBy || undefined}
          onChange={() => onSelect(benefit.id)}
        />
        <span className="min-w-0 flex-1">
          <span className="text-tinta flex flex-wrap items-center gap-2 font-semibold">
            {benefit.title}
            {benefit.recommended ? (
              <span className="bg-success-light text-success rounded-full px-2 py-0.5 text-xs">
                Melhor para este pedido
              </span>
            ) : null}
          </span>
          <span id={reasonId} className="text-text-muted mt-0.5 block text-sm">
            {benefit.eligible
              ? `Você economiza ${formatCurrency(benefit.savings)}.`
              : benefit.reason}
          </span>
        </span>
      </label>
      {!benefit.eligible &&
      benefit.type === 'FREE_PRODUCT' &&
      benefit.reason?.startsWith('Adicione') ? (
        <Link
          href={`/${storeSlug}#product-${benefit.freeProductId}`}
          className="storefront-link mx-3 mb-2 inline-flex min-h-11 items-center font-semibold"
        >
          Adicionar ao pedido
        </Link>
      ) : null}
    </div>
  );
}

export function LoyaltyBenefitsChooser({
  benefits,
  advancedEnabled,
  selectedRewardId,
  couponActive,
  quoteLoading,
  storeSlug,
  onSelect,
  onClear,
  onReplaceCoupon,
}: {
  benefits: LoyaltyBenefit[];
  advancedEnabled: boolean;
  selectedRewardId: string | null;
  couponActive: boolean;
  quoteLoading: boolean;
  storeSlug: string;
  onSelect: (rewardId: string) => void;
  onClear: () => void;
  onReplaceCoupon: (rewardId: string) => void;
}) {
  if (benefits.length === 0) return null;
  const available = advancedEnabled ? benefits : benefits.slice(0, 1);
  const featured =
    available.find((benefit) => benefit.id === selectedRewardId) ??
    available.find((benefit) => benefit.recommended) ??
    available[0]!;
  const alternatives = available.filter((benefit) => benefit.id !== featured.id);
  const couponBlocked = couponActive && featured.reason?.toLowerCase().includes('cupom');
  return (
    <fieldset className="border-tinta/10 bg-kraft rounded-2xl border p-4">
      <legend className="text-tinta px-1 font-bold">Benefício de fidelidade</legend>
      <p className="text-text-muted mt-1 text-sm">
        Escolha agora, com o pedido completo. Você pode usar um benefício por pedido.
      </p>
      {couponActive ? (
        <div
          id="loyalty-coupon-conflict"
          className="bg-warning-light text-tinta mt-3 rounded-xl p-3"
        >
          <p className="text-sm font-semibold">Cupom e fidelidade não acumulam.</p>
          <p className="text-text-muted mt-1 text-sm">
            Você pode manter o cupom ou trocá-lo pelo benefício abaixo.
          </p>
          {featured.eligible || couponBlocked ? (
            <button
              type="button"
              className="storefront-link mt-2 min-h-11 text-sm font-semibold"
              onClick={() => onReplaceCoupon(featured.id)}
            >
              Usar fidelidade no lugar do cupom
            </button>
          ) : null}
        </div>
      ) : null}
      <div className="mt-3 grid gap-2">
        <LoyaltyBenefitOption
          benefit={featured}
          selected={selectedRewardId === featured.id}
          couponActive={couponActive}
          storeSlug={storeSlug}
          onSelect={onSelect}
        />
        {alternatives.length > 0 ? (
          <details className="group">
            <summary className="storefront-link flex min-h-11 cursor-pointer list-none items-center font-semibold">
              Ver outros benefícios ({alternatives.length})
            </summary>
            <div className="mt-2 grid gap-2">
              {alternatives.map((benefit) => (
                <LoyaltyBenefitOption
                  key={benefit.id}
                  benefit={benefit}
                  selected={selectedRewardId === benefit.id}
                  couponActive={couponActive}
                  storeSlug={storeSlug}
                  onSelect={onSelect}
                />
              ))}
            </div>
          </details>
        ) : null}
        {selectedRewardId ? (
          <button
            type="button"
            className="storefront-link min-h-11 justify-self-start font-semibold"
            onClick={onClear}
          >
            Não usar benefício
          </button>
        ) : null}
        {quoteLoading ? (
          <p className="text-text-muted text-sm" role="status">
            Atualizando o total do pedido…
          </p>
        ) : null}
      </div>
    </fieldset>
  );
}

/** Itens da sacola enquanto a cotação com entrega ainda não existe. */
export function CartItemsSummary({
  items,
  quote,
  hint,
}: {
  items: CartItem[];
  quote: CheckoutQuoteDto | null;
  hint: string | null;
}) {
  const subtotal =
    quote?.subtotal ?? items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
  return (
    <div className="space-y-3 text-sm">
      <ul className="space-y-2">
        {items.map((item) => (
          <li key={item.id} className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-tinta font-medium">
                {item.quantity}× {item.productName}
              </p>
              {item.selectedOptions.length > 0 && (
                <p className="text-text-muted break-words">
                  {item.selectedOptions.map((option) => option.name).join(', ')}
                </p>
              )}
            </div>
            <span className="text-tinta shrink-0 font-mono font-semibold">
              {formatCurrency(item.unitPrice * item.quantity)}
            </span>
          </li>
        ))}
      </ul>
      <div className="border-tinta/10 flex items-center justify-between border-t pt-3">
        <span className="text-text-muted">Itens</span>
        <span className="text-tinta font-mono font-semibold">{formatCurrency(subtotal)}</span>
      </div>
      {hint ? <p className="text-text-muted">{hint}</p> : null}
    </div>
  );
}

/** No celular, o pedido fica a um toque nas etapas antes do pagamento. */
export function CheckoutOrderPeek({
  items,
  quote,
  hint,
  awaitingFee = false,
}: {
  items: CartItem[];
  quote: CheckoutQuoteDto | null;
  hint: string | null;
  /** A taxa já foi escolhida e só falta o servidor confirmar: não mostra o total sem ela. */
  awaitingFee?: boolean;
}) {
  const count = items.reduce((sum, item) => sum + item.quantity, 0);
  const total =
    quote?.total ?? items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
  return (
    <details className="storefront-checkout-peek group lg:hidden">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-sm">
        <span className="text-tinta font-semibold">
          Seu pedido · {count} {count === 1 ? 'item' : 'itens'}
        </span>
        <span className="flex items-center gap-2">
          <span className="text-tinta font-mono font-semibold">
            {awaitingFee ? 'Calculando…' : formatCurrency(total)}
          </span>
          <ChevronDown
            className="text-text-muted h-4 w-4 transition-transform group-open:rotate-180"
            aria-hidden="true"
          />
        </span>
      </summary>
      <div className="pt-2 pb-1">
        {quote ? (
          <QuoteSummary quote={quote} />
        ) : (
          <CartItemsSummary items={items} quote={null} hint={hint} />
        )}
      </div>
    </details>
  );
}

export function QuoteSummary({ quote }: { quote: CheckoutQuoteDto }) {
  // Cada oferta aparece pelo nome; a entrega grátis vira "Grátis" na linha da entrega.
  const offerRows = summarizeAdjustments(quote.adjustments, {
    exclude: ['COUPON', 'LOYALTY', 'MANUAL_DISCOUNT', 'FREE_DELIVERY'],
  });
  const freeDelivery = freeDeliveryAmount(quote.adjustments);
  const unlabeledAutomaticDiscount = Math.max(
    0,
    (quote.automaticDiscount ?? 0) -
      freeDelivery -
      offerRows.reduce((total, row) => total + row.amount, 0),
  );
  return (
    <div className="storefront-checkout-summary rounded-2xl p-4">
      <div className="flex items-center gap-2">
        <ReceiptText className="storefront-action-text h-5 w-5" aria-hidden="true" />
        <h2 className="font-display text-tinta text-base font-bold">Resumo do pedido</h2>
      </div>
      <div className="mt-4 space-y-3">
        {quote.lines.map((line) => {
          const loyaltyAdjustment = quote.adjustments?.find(
            (adjustment) => adjustment.type === 'LOYALTY' && adjustment.lineId === line.lineId,
          );
          return (
            <div key={line.lineId} className="flex items-start justify-between gap-3 text-sm">
              <div className="min-w-0">
                {line.offerGroupLineId ? (
                  <span className="text-brand-700 block text-xs font-semibold">
                    Combo:{' '}
                    {
                      quote.offerGroups?.find((group) => group.lineId === line.offerGroupLineId)
                        ?.name
                    }
                  </span>
                ) : null}
                <p className="text-tinta font-medium">
                  {line.quantity}× {line.productName}
                </p>
                {loyaltyAdjustment ? (
                  <span className="text-success mt-0.5 block text-xs font-semibold">
                    Benefício de fidelidade · produto base grátis
                  </span>
                ) : null}
                {line.options.length > 0 && (
                  <p className="text-text-muted mt-1 break-words">
                    {line.options.map((option) => option.name).join(', ')}
                  </p>
                )}
              </div>
              <span className="text-tinta shrink-0 font-mono font-bold">
                {loyaltyAdjustment && loyaltyAdjustment.amount === line.itemTotal
                  ? 'Grátis'
                  : formatCurrency(line.itemTotal)}
              </span>
            </div>
          );
        })}
      </div>
      <dl className="border-tinta/10 mt-4 space-y-2 border-t pt-4 text-sm">
        <div className="flex justify-between gap-3">
          <dt className="text-text-muted">Subtotal</dt>
          <dd className="text-tinta font-mono">{formatCurrency(quote.subtotal)}</dd>
        </div>
        {offerRows.map((row) => (
          <div key={row.key} className="flex justify-between gap-3">
            <dt className="text-success">{row.label}</dt>
            <dd className="text-success font-mono">− {formatCurrency(row.amount)}</dd>
          </div>
        ))}
        {unlabeledAutomaticDiscount > 0 && (
          <div className="flex justify-between gap-3">
            <dt className="text-success">Economia automática</dt>
            <dd className="text-success font-mono">
              − {formatCurrency(unlabeledAutomaticDiscount)}
            </dd>
          </div>
        )}
        {(quote.couponDiscount ?? quote.coupon?.discount ?? 0) > 0 && (
          <div className="flex justify-between gap-3">
            <dt className="text-success">Desconto {quote.coupon?.code}</dt>
            <dd className="text-success font-mono">
              − {formatCurrency(quote.couponDiscount ?? quote.coupon?.discount ?? 0)}
            </dd>
          </div>
        )}
        {(quote.loyaltyDiscount ?? 0) > 0 && (
          <div className="flex justify-between gap-3">
            <dt className="text-success">Benefício de fidelidade</dt>
            <dd className="text-success font-mono">
              − {formatCurrency(quote.loyaltyDiscount ?? 0)}
            </dd>
          </div>
        )}
        {quote.deliveryFee > 0 &&
          (freeDelivery >= quote.deliveryFee ? (
            <div className="flex justify-between gap-3">
              <dt className="text-text-muted">Entrega</dt>
              <dd className="text-success font-mono">
                <span className="text-text-muted mr-2 line-through">
                  {formatCurrency(quote.deliveryFee)}
                </span>
                Grátis
              </dd>
            </div>
          ) : (
            <div className="flex justify-between gap-3">
              <dt className="text-text-muted">Entrega</dt>
              <dd className="text-tinta font-mono">{formatCurrency(quote.deliveryFee)}</dd>
            </div>
          ))}
        <div className="border-tinta/10 flex justify-between gap-3 border-t pt-3 text-base">
          <dt className="text-tinta font-bold">Total</dt>
          <dd className="storefront-action-text font-mono font-bold">
            {formatCurrency(quote.total)}
          </dd>
        </div>
      </dl>
    </div>
  );
}

export function QuoteChanges({
  previous,
  next,
}: {
  previous: CheckoutQuoteDto | null;
  next: CheckoutQuoteDto;
}) {
  const changes = describeQuoteChanges(previous, next);

  return (
    <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm" aria-label="Alterações no pedido">
      {changes.map((change, index) => (
        <li key={`${index}:${change}`}>{change}</li>
      ))}
    </ul>
  );
}

function quoteOptionsLabel(options: CheckoutQuoteDto['lines'][number]['options']) {
  if (options.length === 0) return 'sem adicionais';
  return options.map((option) => `${option.name} (${formatCurrency(option.price)})`).join(', ');
}

function sameQuoteOptions(
  previous: CheckoutQuoteDto['lines'][number]['options'],
  next: CheckoutQuoteDto['lines'][number]['options'],
) {
  if (previous.length !== next.length) return false;
  return previous.every((option, index) => {
    const candidate = next[index];
    return (
      candidate?.id === option.id &&
      candidate.name === option.name &&
      candidate.price === option.price
    );
  });
}

function quoteIssueKey(issue: CheckoutQuoteDto['issues'][number]) {
  return `${issue.lineId ?? 'quote'}:${issue.code}:${issue.message}`;
}

export function describeQuoteChanges(previous: CheckoutQuoteDto | null, next: CheckoutQuoteDto) {
  if (!previous) {
    return [
      'Os valores do pedido foram atualizados. Confira os itens, condições e valores abaixo.',
    ];
  }

  const changes: string[] = [];
  const previousLines = new Map(previous.lines.map((line) => [line.lineId, line]));
  const nextLines = new Map(next.lines.map((line) => [line.lineId, line]));

  for (const line of previous.lines) {
    if (!nextLines.has(line.lineId)) {
      changes.push(`Item removido: ${line.quantity}× ${line.productName}.`);
    }
  }

  for (const line of next.lines) {
    const prior = previousLines.get(line.lineId);
    if (!prior) {
      changes.push(
        `Item adicionado: ${line.quantity}× ${line.productName} por ${formatCurrency(line.itemTotal)}.`,
      );
      continue;
    }

    if (prior.productId !== line.productId) {
      changes.push(`A referência do item ${line.productName} foi atualizada.`);
    }
    if (prior.productName !== line.productName) {
      changes.push(`Nome do item: “${prior.productName}” agora é “${line.productName}”.`);
    }
    if (prior.quantity !== line.quantity) {
      changes.push(`Quantidade de ${line.productName}: ${prior.quantity} → ${line.quantity}.`);
    }
    if (!sameQuoteOptions(prior.options, line.options)) {
      changes.push(
        `Adicionais de ${line.productName}: ${quoteOptionsLabel(prior.options)} → ${quoteOptionsLabel(line.options)}.`,
      );
    }
    if (prior.unitPrice !== line.unitPrice) {
      changes.push(
        `Preço unitário de ${line.productName}: ${formatCurrency(prior.unitPrice)} → ${formatCurrency(line.unitPrice)}.`,
      );
    }
    if (prior.itemTotal !== line.itemTotal) {
      changes.push(
        `Total de ${line.productName}: ${formatCurrency(prior.itemTotal)} → ${formatCurrency(line.itemTotal)}.`,
      );
    }
    if (prior.notes !== line.notes) {
      changes.push(`A observação de ${line.productName} foi atualizada.`);
    }
  }

  if (
    previous.deliveryZoneId !== next.deliveryZoneId ||
    previous.deliveryZoneName !== next.deliveryZoneName
  ) {
    if (next.deliveryZoneName) {
      changes.push(`Região de entrega atualizada para ${next.deliveryZoneName}.`);
    } else {
      changes.push('A região de entrega anterior não está mais disponível.');
    }
  }

  if (
    previous.estimatedMinMinutes !== next.estimatedMinMinutes ||
    previous.estimatedMaxMinutes !== next.estimatedMaxMinutes
  ) {
    if (
      typeof next.estimatedMinMinutes === 'number' &&
      typeof next.estimatedMaxMinutes === 'number'
    ) {
      const range =
        next.estimatedMinMinutes === next.estimatedMaxMinutes
          ? `${next.estimatedMinMinutes} min`
          : `${next.estimatedMinMinutes}–${next.estimatedMaxMinutes} min`;
      changes.push(`Prazo estimado atualizado para ${range}.`);
    } else {
      changes.push('O prazo estimado foi atualizado.');
    }
  }

  const previousCoupon = previous.coupon?.code ?? null;
  const nextCoupon = next.coupon?.code ?? null;
  if (previousCoupon !== nextCoupon) {
    if (!previousCoupon && nextCoupon) {
      changes.push(`Cupom ${nextCoupon} aplicado.`);
    } else if (previousCoupon && !nextCoupon) {
      changes.push(`Cupom ${previousCoupon} removido.`);
    } else {
      changes.push(`Cupom alterado de ${previousCoupon} para ${nextCoupon}.`);
    }
  }

  if (previous.subtotal !== next.subtotal) {
    changes.push(
      `Subtotal: ${formatCurrency(previous.subtotal)} → ${formatCurrency(next.subtotal)}.`,
    );
  }
  if (previous.discount !== next.discount) {
    changes.push(
      `Desconto: ${formatCurrency(previous.discount)} → ${formatCurrency(next.discount)}.`,
    );
  }
  if (previous.deliveryFee !== next.deliveryFee) {
    changes.push(
      `Taxa de entrega: ${formatCurrency(previous.deliveryFee)} → ${formatCurrency(next.deliveryFee)}.`,
    );
  }
  if (previous.total !== next.total) {
    changes.push(`Total: ${formatCurrency(previous.total)} → ${formatCurrency(next.total)}.`);
  }

  const previousIssues = new Set(previous.issues.map(quoteIssueKey));
  const nextIssues = new Set(next.issues.map(quoteIssueKey));
  for (const issue of previous.issues) {
    if (!nextIssues.has(quoteIssueKey(issue))) {
      changes.push(`Resolvido: ${issue.message}`);
    }
  }
  for (const issue of next.issues) {
    if (!previousIssues.has(quoteIssueKey(issue))) {
      changes.push(`Atenção: ${issue.message}`);
    }
  }

  if (previous.canCheckout !== next.canCheckout) {
    changes.push(
      next.canCheckout
        ? 'O pedido está liberado para confirmação.'
        : 'O pedido precisa de ajustes antes da confirmação.',
    );
  }

  if (changes.length === 0) {
    changes.push(
      'Os valores do pedido foram atualizados. Confira os itens, condições e valores abaixo.',
    );
  }
  return changes;
}
