import { MERCHANT_BRAND_NAME } from '@/lib/brand/merchant-brand';
import { isInvoiceOverdue, type BillingDay, type InvoiceForPause } from './invoice-dates';

// Como a cobrança de uma loja aparece no Super Admin. A lista mostra uma linha
// por loja, com a fatura que mais precisa de atenção.

export type StoreBillingStatusKind =
  'REVIEW' | 'OVERDUE' | 'PENDING' | 'TRIAL' | 'CURRENT' | 'EXEMPT';

export interface StoreBillingStatus {
  kind: StoreBillingStatusKind;
  /** Vencimento da fatura, fim do teste ou próximo vencimento. */
  day: BillingDay | null;
  /** Dias de atraso ou dias que faltam do teste. */
  days: number;
  invoiceId: string | null;
}

const ORDER: StoreBillingStatusKind[] = [
  'REVIEW',
  'OVERDUE',
  'PENDING',
  'TRIAL',
  'CURRENT',
  'EXEMPT',
];

export const BILLING_FILTERS = {
  all: { label: 'Todas', kinds: ORDER },
  review: { label: 'Para conferir', kinds: ['REVIEW'] },
  overdue: { label: 'Atrasadas', kinds: ['OVERDUE'] },
  trial: { label: 'Em teste', kinds: ['TRIAL'] },
  current: { label: 'Em dia', kinds: ['PENDING', 'CURRENT'] },
  exempt: { label: 'Isentas', kinds: ['EXEMPT'] },
} as const satisfies Record<string, { label: string; kinds: readonly StoreBillingStatusKind[] }>;

export type BillingFilter = keyof typeof BILLING_FILTERS;

export function toBillingFilter(value: string | undefined): BillingFilter {
  return value && Object.hasOwn(BILLING_FILTERS, value) ? (value as BillingFilter) : 'all';
}

export function matchesBillingFilter(kind: StoreBillingStatusKind, filter: BillingFilter) {
  return (BILLING_FILTERS[filter].kinds as readonly StoreBillingStatusKind[]).includes(kind);
}

export function billingDaysBetween(from: BillingDay, to: BillingDay) {
  return Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
}

export function resolveStoreBillingStatus(
  store: {
    situation: 'EXEMPT' | 'TRIAL' | 'ACTIVE';
    trialEndsOn: BillingDay | null;
    nextDueOn: BillingDay | null;
    invoices: readonly (Pick<InvoiceForPause, 'status' | 'dueOn'> & { id: string })[];
  },
  today: BillingDay,
): StoreBillingStatus {
  const open = store.invoices
    .filter((invoice) => invoice.status === 'IN_REVIEW' || invoice.status === 'PENDING')
    .sort((a, b) => a.dueOn.localeCompare(b.dueOn));
  const invoice = open.find(({ status }) => status === 'IN_REVIEW') ?? open[0];
  if (invoice) {
    const overdue = isInvoiceOverdue(invoice, today);
    return {
      kind: invoice.status === 'IN_REVIEW' ? 'REVIEW' : overdue ? 'OVERDUE' : 'PENDING',
      day: invoice.dueOn,
      days: overdue ? billingDaysBetween(invoice.dueOn, today) : 0,
      invoiceId: invoice.id,
    };
  }
  if (store.situation === 'EXEMPT') return { kind: 'EXEMPT', day: null, days: 0, invoiceId: null };
  if (store.situation === 'TRIAL' && store.trialEndsOn) {
    return {
      kind: 'TRIAL',
      day: store.trialEndsOn,
      days: Math.max(0, billingDaysBetween(today, store.trialEndsOn)),
      invoiceId: null,
    };
  }
  return { kind: 'CURRENT', day: store.nextDueOn, days: 0, invoiceId: null };
}

/** Quem avisou que pagou vem primeiro; depois, o que está há mais tempo esperando. */
export function compareStoreBilling(
  a: { name: string; status: StoreBillingStatus },
  b: { name: string; status: StoreBillingStatus },
) {
  return (
    ORDER.indexOf(a.status.kind) - ORDER.indexOf(b.status.kind) ||
    (a.status.day ?? '').localeCompare(b.status.day ?? '') ||
    a.name.localeCompare(b.name, 'pt-BR')
  );
}

export function storeBillingStatusLabel({ kind, days }: StoreBillingStatus) {
  const count = `${days} ${days === 1 ? 'dia' : 'dias'}`;
  switch (kind) {
    case 'REVIEW':
      return 'Avisou que pagou';
    case 'OVERDUE':
      return `Atrasada ${count}`;
    case 'PENDING':
      return 'Pendente';
    case 'TRIAL':
      return days === 0 ? 'Teste acaba hoje' : `Teste: ${count}`;
    case 'CURRENT':
      return 'Em dia';
    case 'EXEMPT':
      return 'Isenta';
  }
}

const MONTHS = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
] as const;

/** `2027-01-07` → "7 de jan"; com o ano só quando está a mais de seis meses. */
export function formatBillingDay(day: BillingDay, today: BillingDay) {
  const [year, month, date] = day.split('-').map(Number);
  const short = `${date} de ${MONTHS[month! - 1]!.slice(0, 3)}`;
  return Math.abs(billingDaysBetween(today, day)) <= 180 ? short : `${short} de ${year}`;
}

export function formatBillingMonth(period: string) {
  const [year, month] = period.split('-').map(Number);
  return `${MONTHS[month! - 1]} de ${year}`;
}

/** "Fatura de janeiro de 2027" ou a descrição da avulsa. */
export function invoiceTitle(invoice: { periodKey: string | null; description: string | null }) {
  return invoice.periodKey
    ? `Fatura de ${formatBillingMonth(invoice.periodKey)}`
    : (invoice.description ?? 'Fatura avulsa');
}

/** Mensagem pronta do WhatsApp para o dono, conforme a situação. */
export function billingWhatsappMessage(input: {
  storeName: string;
  status: StoreBillingStatus;
  amount: string | null;
  today: BillingDay;
}) {
  const { storeName, status, amount, today } = input;
  const greeting = `Olá! Aqui é do ${MERCHANT_BRAND_NAME}, sobre a loja ${storeName}.`;
  const day = status.day ? formatBillingDay(status.day, today) : '';
  const invoice = `A fatura${amount ? ` de ${amount}` : ''}`;
  switch (status.kind) {
    case 'REVIEW':
      return `${greeting} Recebemos o aviso de pagamento da fatura${amount ? ` de ${amount}` : ''} e estamos conferindo. Pode me mandar o comprovante, por favor?`;
    case 'OVERDUE':
      return `${greeting} ${invoice} venceu em ${day} e ainda não encontramos o pagamento. Se já pagou, me avise. Se precisar de ajuda, é só responder aqui.`;
    case 'PENDING':
      return `${greeting} ${invoice} vence em ${day}. A chave Pix está no painel, em Minha loja > Plano e cobrança.`;
    case 'TRIAL':
      return `${greeting} Seu teste grátis vai até ${day}. Está tudo certo? Posso ajudar em alguma coisa?`;
    default:
      return `${greeting} Posso ajudar em alguma coisa?`;
  }
}
