import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { PosLoyaltyCard } from '@/features/pos/components/pos-loyalty-card';
import type { CheckoutQuoteDto } from '@/types/storefront';

const customer = {
  customerId: 'c1',
  name: 'Ana Ribeiro',
  rewards: [{ id: 'r1', title: 'R$ 10,00 de desconto', validUntil: '26 de janeiro' }],
};
const quoteWith = (data: Partial<CheckoutQuoteDto>) => data as CheckoutQuoteDto;
const benefit = (reason: string | null) => ({
  id: 'r1',
  type: 'FIXED_DISCOUNT' as const,
  title: 'R$ 10,00 de desconto',
  savings: 0,
  eligible: !reason,
  reason,
  replacedProductName: null,
  expiresAt: null,
  freeProductId: null,
  recommended: false,
});

function show(props: Partial<Parameters<typeof PosLoyaltyCard>[0]> = {}) {
  const onSelect = vi.fn();
  render(
    <PosLoyaltyCard
      customer={customer}
      selectedId={undefined}
      quote={undefined}
      loading={false}
      onSelect={onSelect}
      {...props}
    />,
  );
  return onSelect;
}

describe('prêmio do cliente no PDV', () => {
  it('mostra o prêmio e deixa a equipe usar', () => {
    const onSelect = show();
    expect(screen.getByText('Ana Ribeiro tem um prêmio')).toBeVisible();
    expect(screen.getByText('R$ 10,00 de desconto · até 26 de janeiro')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Usar prêmio' }));
    expect(onSelect).toHaveBeenCalledWith('r1');
  });

  it('junta prêmios iguais e separa os diferentes', () => {
    const [first] = customer.rewards;
    const rewards = [
      first!,
      { ...first!, id: 'r2' },
      { id: 'r3', title: 'Brownie grátis', validUntil: null },
    ];
    const onSelect = show({ customer: { ...customer, rewards } });
    expect(screen.getByText('Ana Ribeiro tem 3 prêmios')).toBeVisible();
    expect(screen.getAllByRole('button')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: /R\$ 10,00 de desconto/ }));
    expect(onSelect).toHaveBeenCalledWith('r1');
  });

  it('mostra quanto saiu do total e deixa tirar', () => {
    const onSelect = show({
      selectedId: 'r1',
      quote: quoteWith({ appliedLoyaltyRewardId: 'r1', loyaltyDiscount: 1_000 }),
    });
    expect(screen.getByText('Prêmio de Ana Ribeiro aplicado')).toBeVisible();
    expect(screen.getByRole('status')).toHaveTextContent(/Menos R\$\s10,00 neste pedido/);
    fireEvent.click(screen.getByRole('button', { name: 'Tirar o prêmio' }));
    expect(onSelect).toHaveBeenCalledWith(undefined);
  });

  it('explica por que não dá para usar', () => {
    show({ quote: quoteWith({ loyaltyBenefits: [benefit('Tire o cupom para usar o prêmio.')] }) });
    expect(screen.getByRole('button', { name: 'Usar prêmio' })).toBeDisabled();
    expect(screen.getByRole('status')).toHaveTextContent('Tire o cupom para usar o prêmio.');
  });

  it('avisa quando o prêmio escolhido saiu do total', () => {
    show({ selectedId: 'r1', quote: quoteWith({ appliedLoyaltyRewardId: null }) });
    expect(screen.getByText('O prêmio não entrou neste pedido')).toBeVisible();
  });

  it('não diz que recusou enquanto calcula ou sem itens', () => {
    show({ selectedId: 'r1', loading: true, quote: quoteWith({}) });
    expect(screen.getByRole('status')).toHaveTextContent('Prêmio escolhidoCalculando…');
  });

  it('não aparece para quem não tem prêmio', () => {
    show({ customer: { ...customer, rewards: [] } });
    expect(screen.queryByRole('status')).toBeNull();
  });
});
