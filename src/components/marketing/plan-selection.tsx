'use client';
import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import { findMarketingPlan, marketingPlans, type MarketingPlan } from '@/content/marketing';
import { DEFAULT_SITE_OFFER, type SiteOffer } from '@/domain/billing/site-offer';

function selectionFor(offer: SiteOffer, slug?: MarketingPlan['slug']) {
  return {
    offer,
    trialDays: offer.trialDays,
    plans: marketingPlans(offer.prices),
    plan: findMarketingPlan(slug, offer.prices),
  };
}

type Selection = ReturnType<typeof selectionFor> & {
  select: (slug: MarketingPlan['slug']) => void;
};

const SelectionContext = createContext<Selection>({
  ...selectionFor(DEFAULT_SITE_OFFER),
  select: () => {},
});
export const useSelection = () => useContext(SelectionContext);

/** Plano escolhido na página, com os preços e o prazo de teste atuais. */
export function PlanSelection({
  children,
  offer,
  initialPlan,
}: {
  children: ReactNode;
  offer: SiteOffer;
  initialPlan?: MarketingPlan['slug'];
}) {
  const [slug, select] = useState(initialPlan);
  const value = useMemo(() => ({ ...selectionFor(offer, slug), select }), [offer, slug]);
  return <SelectionContext.Provider value={value}>{children}</SelectionContext.Provider>;
}
