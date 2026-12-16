'use client';

import { useEffect } from 'react';

import {
  captureAttribution,
  trackMarketingEvent,
  type MarketingEventName,
} from '@/lib/marketing/analytics';

const TRACKED_EVENTS = new Set<MarketingEventName>([
  'cta_click',
  'demo_click',
  'whatsapp_click',
  'plan_click',
]);

/**
 * Guarda a origem da visita e transforma cliques em elementos com
 * `data-track="evento"` (e `data-track-location`, `data-track-plan`) em
 * eventos de funil. Não renderiza nada.
 */
export function MarketingAnalytics() {
  useEffect(() => {
    captureAttribution();

    function handleClick(event: MouseEvent) {
      const target = event.target instanceof Element ? event.target : null;
      const element = target?.closest<HTMLElement>('[data-track]');
      const name = element?.dataset.track as MarketingEventName | undefined;
      if (!element || !name || !TRACKED_EVENTS.has(name)) return;
      trackMarketingEvent(name, {
        location: element.dataset.trackLocation,
        plan: element.dataset.trackPlan,
      });
    }

    document.addEventListener('click', handleClick, { capture: true });
    return () => document.removeEventListener('click', handleClick, { capture: true });
  }, []);

  return null;
}
