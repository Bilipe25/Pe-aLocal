import { MONEY_FORMS, type CashCheck, type MoneyForm } from '@/domain/store-day/summary';
import { formatCurrency } from '@/lib/utils';
import type { ClosedDayDto, DayCourierDto, DayPending, StoreDaySummary } from '@/types/store-day';

export const FORM_LABEL: Record<MoneyForm, string> = {
  PIX: 'Pix',
  CASH: 'Dinheiro',
  CARD: 'Cartão',
};

export const CLOSING = '/dashboard/closing';
export const countHref = (date?: string) =>
  date ? `${CLOSING}/count?date=${date}` : `${CLOSING}/count`;
export const dayHref = (date: string) => `${CLOSING}/days/${date}`;
export const courierHref = (shiftId: string) => `${CLOSING}/couriers/${shiftId}`;

export const plural = (count: number, one: string, many: string) =>
  `${count} ${count === 1 ? one : many}`;

/** "sáb, 26 de dez". A data já é a do dia da loja: não passa por fuso. */
export function dayLabel(date: string) {
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'UTC',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  })
    .format(new Date(`${date}T12:00:00Z`))
    .replace(/\./g, '');
}

export function timeLabel(instant: string, timeZone: string) {
  return new Intl.DateTimeFormat('pt-BR', { timeZone, hour: '2-digit', minute: '2-digit' }).format(
    new Date(instant),
  );
}

/** Com o dia quando não é o mesmo: "26/12 às 23:18". */
export function momentLabel(instant: string, timeZone: string) {
  const day = new Intl.DateTimeFormat('pt-BR', {
    timeZone,
    day: '2-digit',
    month: '2-digit',
  }).format(new Date(instant));
  return `${day} às ${timeLabel(instant, timeZone)}`;
}

/** No presente ao contar ("Faltam"), no passado depois de fechado ("Faltaram"). */
export function checkLabel({ kind, cents }: CashCheck, past = false) {
  if (kind === 'EXACT') return 'Bateu certinho';
  const verb = kind === 'MISSING' ? 'Falta' : 'Sobra';
  return `${verb}${past ? 'ram' : 'm'} ${formatCurrency(cents)}`;
}

export function pendingLabels(pending: DayPending) {
  return [
    pending.orders ? plural(pending.orders, 'pedido aberto', 'pedidos abertos') : null,
    pending.tables ? plural(pending.tables, 'mesa aberta', 'mesas abertas') : null,
    pending.pixCount
      ? `${pending.pixCount} Pix para confirmar (${formatCurrency(pending.pixCents)})`
      : null,
    pending.couriers
      ? plural(pending.couriers, 'entregador sem acerto', 'entregadores sem acerto')
      : null,
  ].filter((label): label is string => label !== null);
}

/** O que ainda falta pagar a quem entregou: não muda o total nem a gaveta. */
export function owedToCouriers(couriers: readonly DayCourierDto[]) {
  return couriers.reduce(
    (sum, courier) => sum + (courier.paidFromDrawer ? 0 : courier.earnedCents),
    0,
  );
}

export function courierDifference(courier: DayCourierDto) {
  return courier.returnedCents === null
    ? null
    : courier.returnedCents - courier.initialCents - courier.cashCents;
}

/** Diferença dos acertos em palavras: ela fica com o entregador, não no caixa. */
export function settlementsLabel(couriers: readonly DayCourierDto[]) {
  const settled = couriers.flatMap((courier) => {
    const difference = courierDifference(courier);
    return difference === null ? [] : [difference];
  });
  if (!settled.length) return 'Nenhum acerto';
  const wrong = settled.filter((difference) => difference !== 0);
  if (!wrong.length) return plural(settled.length, 'acerto certo', 'acertos certos');
  const total = wrong.reduce((sum, difference) => sum + difference, 0);
  if (total === 0) return plural(wrong.length, 'acerto com diferença', 'acertos com diferença');
  return `${total < 0 ? 'Faltaram' : 'Sobraram'} ${formatCurrency(Math.abs(total))}`;
}

export type SummaryRow = { label: string; value: string; hint?: string; strong?: boolean };

/** As mesmas linhas na tela, no texto enviado e no papel. */
export function closedDayRows(day: ClosedDayDto) {
  const { summary } = day;
  const { sales, countedCents, check } = day.corrected ?? { ...day, sales: summary.sales };
  const owed = owedToCouriers(summary.couriers);
  const cash: SummaryRow[] = [
    { label: 'Dinheiro no caixa', value: formatCurrency(countedCents) },
    { label: 'Diferença', value: checkLabel(check, true) },
  ];
  if (summary.couriers.length) {
    cash.push({
      label: 'Entregadores',
      value: settlementsLabel(summary.couriers),
      hint: summary.couriers
        .map((courier) => `${courier.name} ${plural(courier.deliveries, 'entrega', 'entregas')}`)
        .join(' · '),
    });
    if (owed) cash.push({ label: 'A pagar aos entregadores', value: formatCurrency(owed) });
  }
  if (summary.withCouriersCents) {
    cash.push({
      label: 'Ficou com entregadores',
      value: formatCurrency(summary.withCouriersCents),
      hint: 'Entra no caixa do dia do acerto',
    });
  }
  const details: SummaryRow[] = [
    {
      label: 'Taxas de entrega',
      value: formatCurrency(summary.deliveryFeeCents),
      hint: 'Já dentro do total',
    },
  ];
  if (summary.serviceFeeCents) {
    details.push({
      label: 'Taxa de serviço',
      value: formatCurrency(summary.serviceFeeCents),
      hint: 'Já dentro do total',
    });
  }
  details.push(
    {
      label: 'Descontos dados',
      value: formatCurrency(summary.discountCents),
      hint: 'Já tirados do total',
    },
    { label: 'Cancelados', value: countAndValue(summary.cancelled), hint: 'Fora do total' },
  );
  if (summary.refunded.count) {
    details.push({
      label: 'Devolvidos',
      value: countAndValue(summary.refunded),
      hint: 'Fora do total',
    });
  }
  return {
    /** Nulo para quem não vê as vendas da loja. */
    total: day.salesHidden ? null : sales.totalCents,
    forms: day.salesHidden
      ? []
      : MONEY_FORMS.map((form) => ({ label: FORM_LABEL[form], cents: sales.forms[form] })),
    cash,
    details: day.salesHidden ? [] : details,
    pending: pendingLabels(summary.pending),
  };
}

function countAndValue({ count, cents }: StoreDaySummary['cancelled']) {
  return count ? `${count} · ${formatCurrency(cents)}` : 'Nenhum';
}

/** Texto do WhatsApp. Leva só números da loja e da equipe, nada de clientes. */
export function summaryMessage(storeName: string, day: ClosedDayDto) {
  const { total, forms, cash, details, pending } = closedDayRows(day);
  const { orderCount } = day.summary;
  return [
    `*Fechamento de ${dayLabel(day.date)}*`,
    storeName,
    '',
    ...(total === null
      ? []
      : [
          `*Total recebido: ${formatCurrency(total)}*`,
          ...forms.map((form) => `${form.label}: ${formatCurrency(form.cents)}`),
          plural(orderCount, 'pedido', 'pedidos'),
          '',
        ]),
    ...cash.map((row) => `${row.label}: ${row.value}`),
    ...(details.length ? ['', ...details.map((row) => `${row.label}: ${row.value}`)] : []),
    ...(pending.length ? ['', `Ficou pendente: ${pending.join(', ')}`] : []),
    ...(day.note ? ['', `Explicação: ${day.note}`] : []),
    ...(day.corrected ? ['', 'Valores com os ajustes feitos depois de fechar.'] : []),
    '',
    `Fechado por ${day.closedByName}, ${momentLabel(day.closedAt, day.summary.timeZone)}.`,
  ]
    .join('\n')
    .replace(/\u00a0/g, ' ');
}
