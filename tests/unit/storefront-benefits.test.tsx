import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { StorefrontBenefits } from '@/components/storefront/storefront-benefits';
import {
  buildStorefrontBenefits,
  loyaltyEarningNote,
  loyaltyRewardLabel,
} from '@/features/storefront/benefits';
import type { PublicStorefrontOfferDto } from '@/types/storefront';

function automatic(
  id: string,
  technicalKind: 'FREE_DELIVERY' | 'CART_FIXED_DISCOUNT' | 'BOGO',
  benefitLabel: string,
  minSubtotal?: number,
): PublicStorefrontOfferDto {
  return {
    kind: 'AUTOMATIC',
    technicalKind,
    id,
    version: 1,
    name: benefitLabel,
    description: null,
    benefitLabel,
    ...(minSubtotal ? { minSubtotal } : {}),
    imageUrl: null,
    imageAssetId: null,
  };
}

describe('buildStorefrontBenefits', () => {
  it('avisa o valor mínimo para ganhar ponto só quando a loja usa a opção', () => {
    const promise = { requiredOrders: 5, rewardLabel: '10% de desconto', minimumOrderValue: 0 };
    const detail = (minimumEarningValue?: number) =>
      buildStorefrontBenefits({ offers: [], loyalty: { ...promise, minimumEarningValue } })[0]
        ?.detail;
    expect(detail(2_000)?.replace(/\s/g, ' ')).toBe('a cada 5 pedidos de R$ 20,00 ou mais');
    expect(detail(0)).toBe('a cada 5 pedidos');
    expect(detail()).toBe('a cada 5 pedidos');
    expect(loyaltyEarningNote(0)).toBeNull();
  });

  it('não mostra nada quando a loja não tem benefício para o pedido todo', () => {
    expect(
      buildStorefrontBenefits({
        offers: [automatic('b', 'BOGO', 'Compre 2 e ganhe 1')],
        loyalty: null,
      }),
    ).toEqual([]);
  });

  it('ordena frete grátis, desconto e fidelidade, e mostra o mínimo', () => {
    const benefits = buildStorefrontBenefits({
      offers: [
        automatic('d', 'CART_FIXED_DISCOUNT', 'R$ 10,00 de desconto no pedido', 6000),
        automatic('f', 'FREE_DELIVERY', 'Entrega grátis', 4000),
      ],
      loyalty: { requiredOrders: 5, rewardLabel: 'R$ 15,00 de desconto', minimumOrderValue: 0 },
    });
    expect(benefits.map((benefit) => [benefit.kind, benefit.title, benefit.detail])).toEqual([
      ['FREE_DELIVERY', 'Entrega grátis', 'acima de R$\u00a040,00'],
      ['CART_DISCOUNT', 'R$ 10,00 de desconto', 'no pedido acima de R$\u00a060,00'],
      ['LOYALTY', 'Fidelidade: R$ 15,00 de desconto', 'a cada 5 pedidos'],
    ]);
  });

  it('mostra só a entrega grátis mais fácil de alcançar e no máximo três itens', () => {
    const benefits = buildStorefrontBenefits({
      offers: [
        automatic('f1', 'FREE_DELIVERY', 'Entrega grátis', 8000),
        automatic('f2', 'FREE_DELIVERY', 'Entrega grátis'),
        automatic('d1', 'CART_FIXED_DISCOUNT', 'R$ 5,00 de desconto no pedido'),
        automatic('d2', 'CART_FIXED_DISCOUNT', 'R$ 8,00 de desconto no pedido'),
        automatic('d3', 'CART_FIXED_DISCOUNT', 'R$ 9,00 de desconto no pedido'),
      ],
    });
    expect(benefits).toHaveLength(3);
    expect(benefits[0]).toMatchObject({ key: 'offer-f2', detail: null });
    expect(benefits.filter((benefit) => benefit.kind === 'FREE_DELIVERY')).toHaveLength(1);
  });

  it('descreve o prêmio da fidelidade', () => {
    const base = { rewardValue: null, percentageBasisPoints: null, freeProductNameSnapshot: null };
    expect(
      loyaltyRewardLabel({ ...base, rewardType: 'PERCENT_DISCOUNT', percentageBasisPoints: 1000 }),
    ).toBe('10% de desconto');
    expect(
      loyaltyRewardLabel({
        ...base,
        rewardType: 'FREE_PRODUCT',
        freeProductNameSnapshot: 'Batata',
      }),
    ).toBe('Batata grátis');
  });
});

describe('StorefrontBenefits', () => {
  it('some quando não há benefícios', () => {
    const { container } = render(
      <StorefrontBenefits benefits={[]} loyaltyHref="/loja/loyalty" onOfferClick={vi.fn()} />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('leva a oferta para a seção de ofertas e a fidelidade para a página dela', () => {
    const onOfferClick = vi.fn();
    render(
      <StorefrontBenefits
        benefits={[
          { key: 'f', kind: 'FREE_DELIVERY', title: 'Entrega grátis', detail: 'acima de R$ 40,00' },
          { key: 'loyalty', kind: 'LOYALTY', title: 'Fidelidade: 10% de desconto', detail: null },
        ]}
        loyaltyHref="/loja/loyalty"
        onOfferClick={onOfferClick}
      />,
    );
    expect(screen.getByRole('region', { name: 'Benefícios da loja' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Entrega grátis/ }));
    expect(onOfferClick).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('link', { name: /Fidelidade/ })).toHaveAttribute(
      'href',
      '/loja/loyalty',
    );
  });
});
