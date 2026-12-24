import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  billingNoticeCopy,
  resolveOwnerNotice,
  type NoticeInvoice,
} from '@/domain/billing/billing-notices';
import { BillingNoticeLink } from '@/features/billing/components/billing-notice-link';
import { buildMerchantBillingNotification } from '@/lib/web-push/merchant-notification';

const nav = vi.hoisted(() => ({ pathname: '/dashboard' }));
vi.mock('next/navigation', () => ({ usePathname: () => nav.pathname }));

const invoice: NoticeInvoice = {
  id: '00000000-0000-4000-8000-000000000001',
  periodKey: '2027-01',
  description: null,
  amountCents: 4990,
  dueOn: '2027-01-07',
  extendedUntil: null,
};
const store = (overrides: Partial<Parameters<typeof resolveOwnerNotice>[0]> = {}) => ({
  trialEndsOn: null,
  pauseStartsOn: null,
  invoices: [{ ...invoice, notFound: false }],
  ...overrides,
});

describe('aviso da cobrança no painel', () => {
  it.each([
    ['2027-01-06', null, undefined],
    ['2027-01-07', null, 'DUE_TODAY'],
    ['2027-01-08', null, 'OVERDUE'],
    ['2027-01-13', '2027-01-15', 'OVERDUE'],
    ['2027-01-14', '2027-01-15', 'PAUSE_TOMORROW'],
    ['2027-01-15', '2027-01-15', 'PAUSED'],
    // Chave desligada: só atraso, sem falar em pausa.
    ['2027-02-15', null, 'OVERDUE'],
  ])('em %s, com pausa em %s, mostra %s', (today, pauseStartsOn, kind) => {
    expect(resolveOwnerNotice(store({ pauseStartsOn }), today)?.kind).toBe(kind);
  });

  it('pagamento não encontrado vem antes de atraso, mas não esconde a pausa', () => {
    const invoices = [{ ...invoice, notFound: true }];
    expect(resolveOwnerNotice(store({ invoices }), '2027-01-12')?.kind).toBe('PAYMENT_NOT_FOUND');
    expect(
      resolveOwnerNotice(store({ invoices, pauseStartsOn: '2027-01-12' }), '2027-01-12')?.kind,
    ).toBe('PAUSED');
  });

  it('teste avisa só nos últimos 5 dias', () => {
    const trial = store({ invoices: [], trialEndsOn: '2027-01-04' });
    expect(resolveOwnerNotice(trial, '2026-12-29')).toBeNull();
    expect(resolveOwnerNotice(trial, '2026-12-30')?.kind).toBe('TRIAL_ENDING');
    expect(resolveOwnerNotice(trial, '2027-01-05')).toBeNull();
    const title = (today: string) =>
      billingNoticeCopy('TRIAL_ENDING', { today, invoice: null, trialEndsOn: '2027-01-04' }).title;
    expect(title('2027-01-03')).toBe('Seu teste grátis termina amanhã');
    expect(title('2027-01-04')).toBe('Seu teste grátis termina hoje');
  });

  it('o aviso do celular abre a fatura e não carrega chave Pix', () => {
    const { payload, topic } = buildMerchantBillingNotification({
      origin: 'https://pedidolocal.test',
      storeId: '00000000-0000-4000-8000-000000000009',
      storeName: 'Pizzaria',
      invoiceId: invoice.id,
      ...billingNoticeCopy('DUE_TODAY', { today: '2027-01-07', invoice }),
    });
    expect(topic.length).toBeLessThanOrEqual(32);
    expect(payload.pedidolocal).toMatchObject({
      type: 'billing',
      relativeUrl: `/dashboard/plan/invoices/${invoice.id}`,
    });
    expect(payload.notification.body).toContain('49,90');
    expect(JSON.stringify(payload)).not.toMatch(/pixKey|recebedor/i);
  });
});

describe('faixa do aviso', () => {
  afterEach(() => {
    nav.pathname = '/dashboard';
  });
  const show = (pathname: string, paused = false) => {
    nav.pathname = pathname;
    return render(
      <BillingNoticeLink
        title="Sua fatura está atrasada"
        body="Pague com Pix."
        href="/dashboard/plan"
        tone="error"
        paused={paused}
      />,
    );
  };

  it('some onde o assunto já está na tela', () => {
    for (const [path, paused] of [
      ['/dashboard/plan', false],
      ['/dashboard/plan/invoices/1', false],
      ['/dashboard', true],
    ] as const) {
      const { container, unmount } = show(path, paused);
      expect(container).toBeEmptyDOMElement();
      unmount();
    }
    show('/dashboard/orders', true);
    expect(screen.getByRole('link', { name: /atrasada/ })).toHaveAttribute(
      'href',
      '/dashboard/plan',
    );
  });
});
