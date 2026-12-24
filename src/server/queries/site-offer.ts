import 'server-only';

import { unstable_cache } from 'next/cache';

import { DEFAULT_SITE_OFFER, sitePlanId, type SiteOffer } from '@/domain/billing/site-offer';
import type { StorePlanKey } from '@/domain/entitlements/plans';
import { SITE_OFFER_CACHE_TAG } from '@/server/cache';
import { getDb } from '@/server/database/client';

async function getSiteOfferFromDb(): Promise<SiteOffer> {
  const db = getDb();
  const keys = Object.keys(DEFAULT_SITE_OFFER.prices) as StorePlanKey[];
  const [settings, plans] = await Promise.all([
    db.platformBillingSettings.findUniqueOrThrow({
      where: { id: 'default' },
      select: { trialDays: true },
    }),
    db.platformPlan.findMany({
      where: { id: { in: keys.map(sitePlanId) } },
      select: { id: true, monthlyPriceCents: true },
    }),
  ]);
  const prices = { ...DEFAULT_SITE_OFFER.prices };
  for (const key of keys) {
    prices[key] =
      plans.find((plan) => plan.id === sitePlanId(key))?.monthlyPriceCents ?? prices[key];
  }
  return { trialDays: settings.trialDays, prices };
}

/**
 * Preços e dias de teste do site. Salvar em Configurações expira a tag e as
 * páginas mudam na hora.
 */
export async function getSiteOffer(): Promise<SiteOffer> {
  try {
    return await unstable_cache(getSiteOfferFromDb, ['site-offer'], {
      tags: [SITE_OFFER_CACHE_TAG],
      revalidate: 300,
    })();
  } catch (error) {
    // O deploy compila antes de aplicar a migration. Fora do build, falhar mantém
    // no ar a última página certa em vez de anunciar um preço antigo.
    if (process.env.NEXT_PHASE === 'phase-production-build') return DEFAULT_SITE_OFFER;
    throw error;
  }
}
