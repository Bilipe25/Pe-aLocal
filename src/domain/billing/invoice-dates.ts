import { getStoreLocalDate } from '@/lib/time/store-time';

// =============================================================================
// Datas da cobrança do PedidoLocal para as lojas
// =============================================================================
//
// Regras puras: quem chama informa o dia de hoje. Um dia é sempre o texto
// `AAAA-MM-DD` em America/Sao_Paulo, sem hora, e vale inteiro: a fatura que
// vence hoje só atrasa amanhã. Dias nesse formato podem ser comparados com < e >.

export const BILLING_TIME_ZONE = 'America/Sao_Paulo';

export const TRIAL_ENDING_NOTICE_DAYS = 5;
export const OVERDUE_NOTICE_DAYS = 3;
/** Dias inteiros garantidos depois de "Não encontrei o pagamento" e ao ligar a pausa. */
export const MIN_DAYS_BEFORE_PAUSE = 2;

export type BillingDay = string;

export interface BillingTerms {
  firstInvoiceDays: number;
  invoiceLeadDays: number;
  overdueDaysToPause: number;
}

export interface InvoiceForPause {
  status: 'PENDING' | 'IN_REVIEW' | 'PAID' | 'CANCELLED';
  dueOn: BillingDay;
  extendedUntil: BillingDay | null;
}

export function billingToday(now: Date): BillingDay {
  return getStoreLocalDate(now, BILLING_TIME_ZONE);
}

/** Coluna de data do banco: o Prisma usa meia-noite UTC, sem fuso. */
export function billingDayToDate(day: BillingDay) {
  return new Date(`${day}T00:00:00.000Z`);
}

export function dateToBillingDay(date: Date): BillingDay {
  return date.toISOString().slice(0, 10);
}

export function addBillingDays(day: BillingDay, days: number): BillingDay {
  const date = billingDayToDate(day);
  date.setUTCDate(date.getUTCDate() + days);
  return dateToBillingDay(date);
}

function latest(...days: (BillingDay | null)[]): BillingDay {
  return days.reduce<BillingDay>((max, day) => (day && day > max ? day : max), '');
}

/** Teste, primeiro vencimento e dia fixo de uma loja que começa hoje. */
export function startTrial(
  startsOn: BillingDay,
  terms: { trialDays: number; firstInvoiceDays: number },
) {
  const trialEndsOn = addBillingDays(startsOn, terms.trialDays);
  return { trialStartsOn: startsOn, trialEndsOn, ...firstDueAfterTrial(trialEndsOn, terms) };
}

/** Também usado ao prolongar o teste: o vencimento acompanha o novo fim. */
export function firstDueAfterTrial(
  trialEndsOn: BillingDay,
  terms: Pick<BillingTerms, 'firstInvoiceDays'>,
) {
  const nextDueOn = addBillingDays(trialEndsOn, terms.firstInvoiceDays);
  return { nextDueOn, billingDay: Number(nextDueOn.slice(8)) };
}

/**
 * Vencimento do mês seguinte. Parte do dia fixo, e não do último vencimento:
 * dia 31 vira 28 em fevereiro e volta a ser 31 em março.
 */
export function nextMonthlyDueOn(dueOn: BillingDay, billingDay: number): BillingDay {
  const year = Number(dueOn.slice(0, 4));
  const month = Number(dueOn.slice(5, 7));
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return dateToBillingDay(new Date(Date.UTC(year, month, Math.min(billingDay, lastDay))));
}

/** Mês da fatura; com a loja, é a chave que o banco não deixa repetir. */
export function invoicePeriodKey(dueOn: BillingDay) {
  return dueOn.slice(0, 7);
}

/** A fatura sai alguns dias antes de vencer, mas nunca durante o teste. */
export function invoiceIssueOn(
  dueOn: BillingDay,
  trialEndsOn: BillingDay | null,
  terms: Pick<BillingTerms, 'invoiceLeadDays'>,
): BillingDay {
  return latest(addBillingDays(dueOn, -terms.invoiceLeadDays), trialEndsOn);
}

/**
 * Vencimento gravado na fatura. Se ela sair atrasada (tarefa parada, preço que
 * faltava), a loja ainda recebe o prazo da primeira fatura; o mês não muda.
 */
export function invoiceDueOnWhenIssued(
  scheduledDueOn: BillingDay,
  issuedOn: BillingDay,
  terms: Pick<BillingTerms, 'firstInvoiceDays'>,
): BillingDay {
  return latest(scheduledDueOn, addBillingDays(issuedOn, terms.firstInvoiceDays));
}

export function isInvoiceOverdue(
  invoice: Pick<InvoiceForPause, 'status' | 'dueOn'>,
  today: BillingDay,
) {
  return invoice.status === 'PENDING' && today > invoice.dueOn;
}

/**
 * Primeiro dia da pausa, ou `null` se não há o que pausar. Uma fatura em
 * conferência segura a loja inteira: o pagamento pode já ter sido feito.
 */
export function storePausesOn(
  invoices: readonly InvoiceForPause[],
  terms: Pick<BillingTerms, 'overdueDaysToPause'>,
): BillingDay | null {
  if (invoices.some((invoice) => invoice.status === 'IN_REVIEW')) return null;
  const days = invoices
    .filter((invoice) => invoice.status === 'PENDING')
    .map((invoice) =>
      addBillingDays(
        latest(addBillingDays(invoice.dueOn, terms.overdueDaysToPause), invoice.extendedUntil),
        1,
      ),
    )
    .sort();
  return days[0] ?? null;
}

export interface AutoPause {
  enabled: boolean;
  enabledOn: BillingDay | null;
}

/**
 * Dia em que a loja para de fato. A pausa só vale com a chave ligada, e nunca
 * logo depois de ela ser ligada; `null` = não vai parar.
 */
export function storePauseStartsOn(
  pausesOn: BillingDay | null,
  autoPause: AutoPause,
): BillingDay | null {
  if (!pausesOn || !autoPause.enabled || !autoPause.enabledOn) return null;
  return latest(pausesOn, addBillingDays(autoPause.enabledOn, MIN_DAYS_BEFORE_PAUSE + 1));
}

export function isStorePaused(
  pausesOn: BillingDay | null,
  autoPause: AutoPause,
  today: BillingDay,
) {
  const startsOn = storePauseStartsOn(pausesOn, autoPause);
  return startsOn !== null && today >= startsOn;
}

/** Prazo depois de "Não encontrei o pagamento": nunca encurta um prazo já dado. */
export function extensionAfterRejection(
  today: BillingDay,
  extendedUntil: BillingDay | null,
): BillingDay {
  return latest(addBillingDays(today, MIN_DAYS_BEFORE_PAUSE), extendedUntil);
}

export function trialEndingNoticeOn(trialEndsOn: BillingDay): BillingDay {
  return addBillingDays(trialEndsOn, -TRIAL_ENDING_NOTICE_DAYS);
}

export function invoiceNoticeDays(dueOn: BillingDay, pausesOn: BillingDay | null) {
  return {
    dueToday: dueOn,
    overdue: addBillingDays(dueOn, OVERDUE_NOTICE_DAYS),
    pauseTomorrow: pausesOn ? addBillingDays(pausesOn, -1) : null,
  };
}
