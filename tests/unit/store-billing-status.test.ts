import { describe, expect, it } from 'vitest';

import {
  billingWhatsappMessage,
  compareStoreBilling,
  formatBillingDay,
  invoiceTitle,
  matchesBillingFilter,
  resolveStoreBillingStatus,
  storeBillingStatusLabel,
  toBillingFilter,
} from '@/domain/billing/store-billing-status';

const TODAY = '2026-12-23';
const store = (
  situation: 'EXEMPT' | 'TRIAL' | 'ACTIVE',
  invoices: { id: string; status: 'PENDING' | 'IN_REVIEW' | 'PAID'; dueOn: string }[] = [],
) =>
  resolveStoreBillingStatus(
    { situation, trialEndsOn: '2027-01-04', nextDueOn: '2027-01-07', invoices },
    TODAY,
  );

describe('situação da loja na lista de cobranças', () => {
  it('mostra o que mais precisa de atenção', () => {
    const late = { id: 'a', status: 'PENDING' as const, dueOn: '2026-12-20' };
    const review = { id: 'b', status: 'IN_REVIEW' as const, dueOn: '2026-12-22' };
    expect(storeBillingStatusLabel(store('ACTIVE', [late, review]))).toBe('Avisou que pagou');
    expect(storeBillingStatusLabel(store('ACTIVE', [late]))).toBe('Atrasada 3 dias');
    expect(store('ACTIVE', [{ ...late, dueOn: TODAY }]).kind).toBe('PENDING');
    expect(store('ACTIVE', [{ ...late, status: 'PAID' }]).kind).toBe('CURRENT');
    expect(storeBillingStatusLabel(store('TRIAL'))).toBe('Teste: 12 dias');
    expect(store('EXEMPT')).toMatchObject({ kind: 'EXEMPT', day: null });
  });

  it('põe quem avisou que pagou em primeiro e o atraso mais antigo antes', () => {
    const rows = [
      { name: 'Isenta', status: store('EXEMPT') },
      { name: 'Teste', status: store('TRIAL') },
      {
        name: 'Atraso novo',
        status: store('ACTIVE', [{ id: '1', status: 'PENDING', dueOn: '2026-12-20' }]),
      },
      {
        name: 'Atraso velho',
        status: store('ACTIVE', [{ id: '2', status: 'PENDING', dueOn: '2026-12-01' }]),
      },
      {
        name: 'Avisou',
        status: store('ACTIVE', [{ id: '3', status: 'IN_REVIEW', dueOn: '2026-12-22' }]),
      },
    ];
    expect(rows.sort(compareStoreBilling).map((row) => row.name)).toEqual([
      'Avisou',
      'Atraso velho',
      'Atraso novo',
      'Teste',
      'Isenta',
    ]);
  });

  it('ignora filtro inventado no endereço', () => {
    expect(toBillingFilter('overdue')).toBe('overdue');
    expect(toBillingFilter('constructor')).toBe('all');
    expect(toBillingFilter(undefined)).toBe('all');
    expect(matchesBillingFilter('PENDING', 'current')).toBe(true);
  });

  it('escreve datas, títulos e a mensagem do WhatsApp', () => {
    expect(formatBillingDay('2026-12-20', TODAY)).toBe('20 de dez');
    expect(formatBillingDay('2027-01-07', TODAY)).toBe('7 de jan');
    expect(formatBillingDay('2027-12-07', TODAY)).toBe('7 de dez de 2027');
    expect(invoiceTitle({ periodKey: '2027-01', description: null })).toBe(
      'Fatura de janeiro de 2027',
    );
    expect(
      billingWhatsappMessage({
        storeName: 'Loja',
        status: store('ACTIVE', [{ id: 'a', status: 'PENDING', dueOn: '2026-12-20' }]),
        amount: 'R$ 49,90',
        today: TODAY,
      }),
    ).toContain('A fatura de R$ 49,90 venceu em 20 de dez');
  });
});
