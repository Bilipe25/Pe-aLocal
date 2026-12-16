'use client';

import { useSelection } from './plan-selection';
import { MessageCircle } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';

import { WHATSAPP_DEFAULT_MESSAGE, whatsappLink } from '@/content/marketing';

/**
 * Barra fixa do celular: aparece depois que o hero sai da tela e some quando
 * a chamada final (ou o rodapé) aparece, para não repetir botões.
 */
export function MobileCtaBar({
  heroId = 'hero-title',
  endId = 'cta-final-title',
}: {
  heroId?: string;
  endId?: string;
}) {
  const { plan } = useSelection();
  const [footerVisible, setFooterVisible] = useState(false);
  const [offerVisible, setOfferVisible] = useState(false);
  const [heroVisible, setHeroVisible] = useState(true);
  const [endVisible, setEndVisible] = useState(false);

  useEffect(() => {
    const hero = document.getElementById(heroId)?.closest('section');
    const end = document.getElementById(endId)?.closest('section');
    if (!hero || typeof IntersectionObserver === 'undefined') return;

    const footer = document.querySelector('footer');
    const offers = document.getElementById('precos');
    const otherActions = document.querySelectorAll(
      '[data-track-location=demonstracao][data-track=cta_click],[data-track-location=calculadora]',
    );
    const shown = new Set<Element>();
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.target === footer) setFooterVisible(entry.isIntersecting);
        if (entry.target === offers || Array.from(otherActions).includes(entry.target)) {
          if (entry.isIntersecting) shown.add(entry.target);
          else shown.delete(entry.target);
          setOfferVisible(shown.size > 0);
        }
        if (entry.target === hero) setHeroVisible(entry.isIntersecting);
        if (entry.target === end) setEndVisible(entry.isIntersecting);
      }
    });
    observer.observe(hero);
    otherActions.forEach((action) => observer.observe(action));
    if (footer) observer.observe(footer);
    if (offers) observer.observe(offers);
    if (end) observer.observe(end);
    return () => observer.disconnect();
  }, [heroId, endId]);

  const visible = !heroVisible && !endVisible && !footerVisible && !offerVisible;

  return (
    <div
      className="mk-cta-bar border-border bg-papel/95 fixed inset-x-0 bottom-0 z-40 border-t px-4 pt-3 shadow-[0_-8px_24px_-12px_rgb(36_28_21/0.25)] backdrop-blur-md sm:hidden"
      style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
      data-visible={visible ? 'true' : 'false'}
      aria-hidden={visible ? undefined : true}
      inert={!visible}
    >
      <div className="flex items-center gap-3">
        <Link
          href={'/comecar?plano=' + plan.slug}
          data-track="cta_click"
          data-track-location="barra_celular"
          className="bg-brand-600 hover:bg-brand-700 inline-flex min-h-12 flex-1 flex-col items-center justify-center rounded-xl px-4 text-white transition-colors"
        >
          <span className="text-base leading-tight font-semibold">Testar o {plan.name} grátis</span>
        </Link>
        <a
          href={whatsappLink(WHATSAPP_DEFAULT_MESSAGE)}
          target="_blank"
          rel="noopener noreferrer"
          data-track="whatsapp_click"
          data-track-location="barra_celular"
          className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#1f8f4e] text-white"
        >
          <MessageCircle className="h-6 w-6" aria-hidden="true" />
          <span className="sr-only">Falar no WhatsApp (abre em nova aba)</span>
        </a>
      </div>
    </div>
  );
}
