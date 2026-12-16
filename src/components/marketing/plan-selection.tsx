'use client';
import { createContext, useContext, useState, type ReactNode } from 'react';
import { DEFAULT_PLAN, type MarketingPlan } from '@/content/marketing';
const Selection = createContext<{ plan: MarketingPlan; select: (plan: MarketingPlan) => void }>({
  plan: DEFAULT_PLAN,
  select: () => {},
});
export const useSelection = () => useContext(Selection);
export function PlanSelection({
  children,
  initialPlan = DEFAULT_PLAN,
}: {
  children: ReactNode;
  initialPlan?: MarketingPlan;
}) {
  const [plan, select] = useState(initialPlan);
  return <Selection.Provider value={{ plan, select }}>{children}</Selection.Provider>;
}
