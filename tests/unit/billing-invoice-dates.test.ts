import { describe, expect, it } from 'vitest';

import {
  addBillingDays,
  billingDayToDate,
  billingToday,
  dateToBillingDay,
  extensionAfterRejection,
  firstDueAfterTrial,
  invoiceDueOnWhenIssued,
  invoiceIssueOn,
  invoiceNoticeDays,
  invoicePeriodKey,
  isInvoiceOverdue,
  isStorePaused,
  nextMonthlyDueOn,
  startTrial,
  storePausesOn,
  trialEndingNoticeOn,
  type InvoiceForPause,
} from '@/domain/billing/invoice-dates';

const TERMS = { trialDays: 30, firstInvoiceDays: 3, invoiceLeadDays: 7, overdueDaysToPause: 7 };
const pending = (dueOn: string, extendedUntil: string | null = null): InvoiceForPause => ({
  status: 'PENDING',
  dueOn,
  extendedUntil,
});

describe('dia da cobrança', () => {
  it('vira à meia-noite de São Paulo, não de Londres', () => {
    expect(billingToday(new Date('2027-01-08T02:59:59Z'))).toBe('2027-01-07');
    expect(billingToday(new Date('2027-01-08T03:00:00Z'))).toBe('2027-01-08');
  });

  it('vai e volta da coluna de data sem mudar de dia', () => {
    expect(dateToBillingDay(billingDayToDate('2027-01-31'))).toBe('2027-01-31');
    expect(addBillingDays('2026-12-31', 1)).toBe('2027-01-01');
  });
});

describe('loja nova que começa em 5 de dezembro', () => {
  const trial = startTrial('2026-12-05', TERMS);

  it('termina o teste em 4/jan e vence em 7/jan', () => {
    expect(trial).toEqual({
      trialStartsOn: '2026-12-05',
      trialEndsOn: '2027-01-04',
      nextDueOn: '2027-01-07',
      billingDay: 7,
    });
    expect(trialEndingNoticeOn(trial.trialEndsOn)).toBe('2026-12-30');
  });

  it('gera a primeira fatura no fim do teste e as outras 7 dias antes', () => {
    expect(invoiceIssueOn('2027-01-07', trial.trialEndsOn, TERMS)).toBe('2027-01-04');
    expect(invoiceIssueOn('2027-02-07', trial.trialEndsOn, TERMS)).toBe('2027-01-31');
  });

  it('sem pagar, avisa em 7, 10 e 14/jan e pausa em 15/jan', () => {
    const pausesOn = storePausesOn([pending('2027-01-07')], TERMS);
    expect(pausesOn).toBe('2027-01-15');
    expect(invoiceNoticeDays('2027-01-07', pausesOn)).toEqual({
      dueToday: '2027-01-07',
      overdue: '2027-01-10',
      pauseTomorrow: '2027-01-14',
    });
  });

  it('prolongar o teste leva o vencimento junto', () => {
    expect(firstDueAfterTrial('2027-01-14', TERMS)).toEqual({
      nextDueOn: '2027-01-17',
      billingDay: 17,
    });
  });
});

describe('vencimento mensal', () => {
  it('dia 31 usa o último dia do mês curto e depois volta', () => {
    const dues = ['2026-12-31'];
    for (let i = 0; i < 5; i += 1) dues.push(nextMonthlyDueOn(dues.at(-1)!, 31));
    expect(dues).toEqual([
      '2026-12-31',
      '2027-01-31',
      '2027-02-28',
      '2027-03-31',
      '2027-04-30',
      '2027-05-31',
    ]);
  });

  it('respeita o ano bissexto e nunca repete o mês em dez anos', () => {
    expect(nextMonthlyDueOn('2028-01-30', 30)).toBe('2028-02-29');
    for (const day of [1, 7, 28, 29, 30, 31]) {
      let due = '2027-01-01';
      const months = new Set<string>();
      for (let i = 0; i < 120; i += 1) {
        due = nextMonthlyDueOn(due, day);
        months.add(invoicePeriodKey(due));
      }
      expect(months.size).toBe(120);
    }
  });

  it('fatura que sai atrasada ainda dá prazo para pagar', () => {
    expect(invoiceDueOnWhenIssued('2027-02-07', '2027-01-31', TERMS)).toBe('2027-02-07');
    expect(invoiceDueOnWhenIssued('2027-02-07', '2027-02-20', TERMS)).toBe('2027-02-23');
  });
});

describe('atraso e pausa', () => {
  it('o dia do vencimento conta inteiro', () => {
    expect(isInvoiceOverdue(pending('2027-01-07'), '2027-01-07')).toBe(false);
    expect(isInvoiceOverdue(pending('2027-01-07'), '2027-01-08')).toBe(true);
    expect(isInvoiceOverdue({ status: 'IN_REVIEW', dueOn: '2027-01-07' }, '2027-02-01')).toBe(
      false,
    );
  });

  it('"Já paguei" na véspera segura a pausa, mesmo com outra fatura atrasada', () => {
    const inReview = { ...pending('2027-01-07'), status: 'IN_REVIEW' as const };
    expect(storePausesOn([inReview], TERMS)).toBeNull();
    expect(storePausesOn([inReview, pending('2026-12-07')], TERMS)).toBeNull();
  });

  it('paga e cancelada não pausam; vale a pendente mais antiga', () => {
    const paid = { ...pending('2026-11-07'), status: 'PAID' as const };
    const cancelled = { ...pending('2026-12-07'), status: 'CANCELLED' as const };
    expect(storePausesOn([], TERMS)).toBeNull();
    expect(storePausesOn([paid, cancelled], TERMS)).toBeNull();
    expect(storePausesOn([paid, pending('2027-02-07'), pending('2027-01-07')], TERMS)).toBe(
      '2027-01-15',
    );
  });

  it('"Não encontrei o pagamento" dá pelo menos 2 dias e não encurta prazo maior', () => {
    const until = extensionAfterRejection('2027-01-20', null);
    expect(until).toBe('2027-01-22');
    expect(storePausesOn([pending('2027-01-07', until)], TERMS)).toBe('2027-01-23');
    expect(extensionAfterRejection('2027-01-20', '2027-01-30')).toBe('2027-01-30');
    // Rejeitada antes do vencimento: vale o prazo normal.
    expect(storePausesOn([pending('2027-01-07', '2027-01-06')], TERMS)).toBe('2027-01-15');
  });

  it('com a chave desligada ninguém é pausado; ao ligar, há 2 dias inteiros', () => {
    const off = { enabled: false, enabledOn: null };
    const on = { enabled: true, enabledOn: '2027-03-01' };
    expect(isStorePaused('2027-01-15', off, '2027-06-01')).toBe(false);
    expect(isStorePaused('2027-01-15', on, '2027-03-03')).toBe(false);
    expect(isStorePaused('2027-01-15', on, '2027-03-04')).toBe(true);
    expect(isStorePaused('2027-04-15', on, '2027-04-14')).toBe(false);
    expect(isStorePaused('2027-04-15', on, '2027-04-15')).toBe(true);
    expect(isStorePaused(null, on, '2027-04-15')).toBe(false);
  });
});
