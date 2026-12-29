import { formatCurrency } from '@/lib/utils';

import {
  addBillingDays,
  OVERDUE_NOTICE_DAYS,
  TRIAL_ENDING_NOTICE_DAYS,
  type BillingDay,
} from './invoice-dates';
import { billingDaysBetween, formatBillingDay, invoiceTitle } from './store-billing-status';

// Avisos da cobrança para o dono. O texto é o mesmo no celular e no painel.

export type BillingNoticeKind =
  'TRIAL_ENDING' | 'DUE_TODAY' | 'OVERDUE' | 'PAUSE_TOMORROW' | 'PAYMENT_NOT_FOUND' | 'PAUSED';

export interface NoticeInvoice {
  id: string;
  periodKey: string | null;
  description: string | null;
  amountCents: number;
  dueOn: BillingDay;
  extendedUntil: BillingDay | null;
}

/** Aviso de cobrança só toca no celular nesta faixa, no horário de Brasília. */
export const NOTICE_HOURS = { from: '09:00', until: '21:00' };

/** Se a tarefa ficar parada, um aviso ainda sai com até 2 dias de atraso; depois, não. */
const LATE_NOTICE_DAYS = 2;

export function overdueNoticeWindow(today: BillingDay) {
  const last = addBillingDays(today, -OVERDUE_NOTICE_DAYS);
  return { from: addBillingDays(last, -LATE_NOTICE_DAYS), to: last };
}

export function trialNoticeWindow(today: BillingDay) {
  return { from: today, to: addBillingDays(today, TRIAL_ENDING_NOTICE_DAYS) };
}

/** Aviso mais importante para mostrar no painel agora; `null` = nada a avisar. */
export function resolveOwnerNotice<T extends Pick<NoticeInvoice, 'dueOn'> & { notFound: boolean }>(
  store: {
    trialEndsOn: BillingDay | null;
    /** Início da pausa, já considerando a chave da pausa automática. */
    pauseStartsOn: BillingDay | null;
    /** Só as pendentes, com a que pausa primeiro na frente. */
    invoices: readonly T[];
  },
  today: BillingDay,
): { kind: BillingNoticeKind; invoice: T | null } | null {
  const first = store.invoices[0] ?? null;
  if (first && store.pauseStartsOn && store.pauseStartsOn <= today) {
    return { kind: 'PAUSED', invoice: first };
  }
  if (first && store.pauseStartsOn === addBillingDays(today, 1)) {
    return { kind: 'PAUSE_TOMORROW', invoice: first };
  }
  const find = (match: (invoice: T) => boolean) => store.invoices.find(match);
  const notFound = find((invoice) => invoice.notFound);
  if (notFound) return { kind: 'PAYMENT_NOT_FOUND', invoice: notFound };
  const overdue = find((invoice) => invoice.dueOn < today);
  if (overdue) return { kind: 'OVERDUE', invoice: overdue };
  const dueToday = find((invoice) => invoice.dueOn === today);
  if (dueToday) return { kind: 'DUE_TODAY', invoice: dueToday };
  const trial = trialNoticeWindow(today);
  if (store.trialEndsOn && store.trialEndsOn >= trial.from && store.trialEndsOn <= trial.to) {
    return { kind: 'TRIAL_ENDING', invoice: null };
  }
  return null;
}

function inDays(days: number) {
  return days <= 0 ? 'hoje' : days === 1 ? 'amanhã' : `em ${days} dias`;
}

/** Na tela bloqueada o valor da fatura não aparece: o título já diz o que houve. */
export function billingPushCopy(...args: Parameters<typeof billingNoticeCopy>) {
  const copy = billingNoticeCopy(...args);
  switch (args[0]) {
    case 'DUE_TODAY':
      return { ...copy, body: 'Toque para ver a fatura e pagar com Pix.' };
    case 'OVERDUE':
      return { ...copy, body: 'Toque para ver a fatura. Se já pagou, avise por lá.' };
    case 'PAUSE_TOMORROW':
      return { ...copy, body: 'Pague ou avise que já pagou para continuar recebendo pedidos.' };
    default:
      return copy;
  }
}

export function billingNoticeCopy(
  kind: BillingNoticeKind,
  data: {
    today: BillingDay;
    invoice: NoticeInvoice | null;
    trialEndsOn?: BillingDay | null;
    nextDueOn?: BillingDay | null;
  },
): { title: string; body: string } {
  const { today, invoice, trialEndsOn, nextDueOn } = data;
  const name = invoice ? invoiceTitle(invoice) : 'Fatura';
  const amount = invoice ? formatCurrency(invoice.amountCents) : '';
  switch (kind) {
    case 'TRIAL_ENDING':
      return {
        title: trialEndsOn
          ? `Seu teste grátis termina ${inDays(billingDaysBetween(today, trialEndsOn))}`
          : 'Seu teste grátis está acabando',
        body: nextDueOn
          ? `A primeira fatura vence em ${formatBillingDay(nextDueOn, today)}.`
          : 'Veja os próximos passos em Plano e cobrança.',
      };
    case 'DUE_TODAY':
      return { title: 'Sua fatura vence hoje', body: `${name}: ${amount}. Pague com Pix.` };
    case 'OVERDUE':
      return {
        title: 'Sua fatura está atrasada',
        body: `${name}: ${amount}, venceu em ${invoice ? formatBillingDay(invoice.dueOn, today) : ''}. Se já pagou, avise na fatura.`,
      };
    case 'PAUSE_TOMORROW':
      return {
        title: 'Sua loja será pausada amanhã',
        body: `${name}: ${amount}. Pague ou avise que já pagou para continuar recebendo pedidos.`,
      };
    case 'PAYMENT_NOT_FOUND':
      return {
        title: 'Não encontramos seu pagamento',
        body: `${name}: confira o Pix no seu banco.${
          invoice?.extendedUntil && invoice.extendedUntil >= today
            ? ` Você tem até ${formatBillingDay(invoice.extendedUntil, today)} para resolver.`
            : ''
        }`,
      };
    case 'PAUSED':
      return {
        title: 'Seu painel está pausado',
        body: 'Pague a fatura para voltar a receber pedidos.',
      };
  }
}
