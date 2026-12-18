'use client';

import Link from 'next/link';
import { BadgePercent, ChevronRight, Gift, Truck, type LucideIcon } from 'lucide-react';

import type { StorefrontBenefit, StorefrontBenefitKind } from '@/features/storefront/benefits';

const ICONS: Record<StorefrontBenefitKind, LucideIcon> = {
  FREE_DELIVERY: Truck,
  CART_DISCOUNT: BadgePercent,
  LOYALTY: Gift,
};

interface StorefrontBenefitsProps {
  benefits: StorefrontBenefit[];
  /** Destino da pílula de fidelidade (página com o progresso do cliente). */
  loyaltyHref: string;
  /** Leva às condições das ofertas automáticas, na seção "Ofertas". */
  onOfferClick: () => void;
}

/**
 * Faixa curta logo abaixo da busca com o que vale para o pedido inteiro.
 * Some quando a loja não tem nenhum benefício ativo: nada de faixa vazia.
 */
export function StorefrontBenefits({
  benefits,
  loyaltyHref,
  onOfferClick,
}: StorefrontBenefitsProps) {
  if (benefits.length === 0) return null;
  return (
    <section className="storefront-benefits" aria-label="Benefícios da loja">
      <ul className="storefront-benefits-track">
        {benefits.map((benefit) => {
          const Icon = ICONS[benefit.kind];
          const content = (
            <>
              <Icon className="storefront-benefit-icon" aria-hidden="true" />
              <span className="storefront-benefit-copy">
                <strong>{benefit.title}</strong>
                {benefit.detail && <span>{benefit.detail}</span>}
              </span>
              <ChevronRight className="storefront-benefit-arrow" aria-hidden="true" />
            </>
          );
          return (
            <li key={benefit.key}>
              {benefit.kind === 'LOYALTY' ? (
                <Link href={loyaltyHref} className="storefront-benefit">
                  {content}
                </Link>
              ) : (
                <button type="button" className="storefront-benefit" onClick={onOfferClick}>
                  {content}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
