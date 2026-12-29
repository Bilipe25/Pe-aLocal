import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import {
  StorefrontBenefitsCard,
  type StorefrontLoyaltyProgress,
} from '@/components/storefront/storefront-benefits-card';

const cycle = {
  progress: 2,
  requiredOrders: 5,
  rewardLabel: 'R$ 10,00 de desconto',
  earningNote: 'Só ganham ponto pedidos a partir de R$ 20,00 em itens.',
};

function openCard(loyalty: Partial<StorefrontLoyaltyProgress>) {
  render(
    <StorefrontBenefitsCard
      storeId="loja-1"
      storeSlug="loja"
      loyalty={{ cycle, availableRewards: 0, nearestExpiryLabel: null, ...loyalty }}
      coupons={[]}
    />,
  );
}

describe('fidelidade na aba Loja', () => {
  it('ligada, mostra quanto falta', () => {
    openCard({ paused: false });
    expect(screen.getByRole('link', { name: /Faltam 3 pedidos/ })).toHaveTextContent(
      cycle.earningNote,
    );
  });

  it('pausada, diz que os pedidos estão guardados em vez de cobrar mais', () => {
    openCard({ paused: true });
    const row = screen.getByRole('link', { name: /Fidelidade pausada pela loja/ });
    expect(row).toHaveTextContent('Seus 2 pedidos estão guardados.');
    expect(row).not.toHaveTextContent(/Faltam|Só ganham ponto/);
  });

  it('pausada com um pedido só, fala no singular', () => {
    openCard({ paused: true, cycle: { ...cycle, progress: 1 } });
    expect(screen.getByText('Seu pedido está guardado.')).toBeVisible();
  });
});
