// =============================================================================
// Funil da página de vendas
// =============================================================================
//
// Eventos sem dependência de fornecedor: se a página carregar Plausible, GA4
// (gtag) ou Google Tag Manager (dataLayer), o evento chega lá; sem nenhum
// deles, nada é enviado. A origem da visita (UTM, gclid, fbclid e site de
// origem) fica só no sessionStorage do navegador e vai junto na mensagem do
// WhatsApp, para saber qual canal trouxe cada lojista.

export type MarketingEventName =
  | 'cta_click'
  | 'demo_click'
  | 'demo_view'
  | 'demo_segment'
  | 'calculator_share'
  | 'signup_step'
  | 'setup_step'
  | 'trial_welcome'
  | 'plan_selected'
  | 'signup_started'
  | 'whatsapp_click'
  | 'plan_click'
  | 'calculator_used'
  | 'lead_whatsapp'
  | 'signup_submitted';

export type MarketingEventProps = Record<string, string | number | undefined>;

type AnalyticsWindow = Window & {
  plausible?: (name: string, options?: { props?: MarketingEventProps }) => void;
  gtag?: (command: 'event', name: string, params?: MarketingEventProps) => void;
  dataLayer?: unknown[];
};

export function trackMarketingEvent(name: MarketingEventName, props: MarketingEventProps = {}) {
  if (typeof window === 'undefined') return;
  const target = window as AnalyticsWindow;
  const cleanProps = Object.fromEntries(
    Object.entries(props).filter(([, value]) => value !== undefined && value !== ''),
  ) as MarketingEventProps;

  try {
    target.plausible?.(name, { props: cleanProps });
    target.gtag?.('event', name, cleanProps);
    if (Array.isArray(target.dataLayer)) target.dataLayer.push({ event: name, ...cleanProps });
    window.dispatchEvent(
      new CustomEvent('pedidolocal:marketing', { detail: { name, props: cleanProps } }),
    );
  } catch {
    // Analytics nunca pode quebrar a página.
  }
}

export const ATTRIBUTION_STORAGE_KEY = 'pedidolocal:attribution';

const ATTRIBUTION_PARAMS = [
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_content',
  'utm_term',
  'gclid',
  'fbclid',
] as const;

export type Attribution = Partial<Record<(typeof ATTRIBUTION_PARAMS)[number], string>> & {
  referrer?: string;
};

const MAX_VALUE_LENGTH = 80;

function sanitize(value: string | null | undefined) {
  if (!value) return undefined;
  const trimmed = value
    .replace(/[\r\n\t]+/g, ' ')
    .trim()
    .slice(0, MAX_VALUE_LENGTH);
  return trimmed || undefined;
}

/** Lê a origem da visita a partir da URL e do referrer (só quando externo). */
export function parseAttribution(
  search: string,
  referrer: string | null | undefined,
  currentHost: string,
): Attribution | null {
  const params = new URLSearchParams(search);
  const attribution: Attribution = {};
  for (const key of ATTRIBUTION_PARAMS) {
    const value = sanitize(params.get(key));
    if (value) attribution[key] = value;
  }

  if (referrer) {
    try {
      const host = new URL(referrer).hostname;
      if (host && host !== currentHost) attribution.referrer = sanitize(host);
    } catch {
      // referrer inválido: ignora
    }
  }

  return Object.keys(attribution).length > 0 ? attribution : null;
}

/** Guarda a primeira origem da sessão; visitas internas não a sobrescrevem. */
export function captureAttribution() {
  if (typeof window === 'undefined') return;
  try {
    const parsed = parseAttribution(
      window.location.search,
      document.referrer,
      window.location.hostname,
    );
    if (!parsed) return;
    const hasCampaign = ATTRIBUTION_PARAMS.some((key) => parsed[key]);
    if (!hasCampaign && window.sessionStorage.getItem(ATTRIBUTION_STORAGE_KEY)) return;
    window.sessionStorage.setItem(ATTRIBUTION_STORAGE_KEY, JSON.stringify(parsed));
  } catch {
    // sessionStorage indisponível (modo privado, bloqueio): segue sem origem
  }
}

export function readAttribution(): Attribution | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(ATTRIBUTION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const attribution: Attribution = {};
    for (const key of [...ATTRIBUTION_PARAMS, 'referrer'] as const) {
      const value = typeof parsed[key] === 'string' ? sanitize(parsed[key]) : undefined;
      if (value) attribution[key] = value;
    }
    return Object.keys(attribution).length > 0 ? attribution : null;
  } catch {
    return null;
  }
}

/** Resumo curto e legível da origem, para a mensagem do WhatsApp. */
export function formatAttribution(attribution: Attribution | null | undefined) {
  if (!attribution) return null;
  const campaign = [attribution.utm_source, attribution.utm_medium, attribution.utm_campaign]
    .filter(Boolean)
    .join(' / ');
  if (campaign) return campaign;
  if (attribution.gclid) return 'anúncio Google';
  if (attribution.fbclid) return 'Facebook/Instagram';
  if (attribution.referrer) return attribution.referrer;
  return null;
}
