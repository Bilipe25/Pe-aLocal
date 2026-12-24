'use client';

import { MessageCircle } from 'lucide-react';
import { useId, useState } from 'react';

import { MERCHANT_BRAND_NAME } from '@/lib/brand/merchant-brand';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  findMarketingPlan,
  formatBRL,
  trialLabel,
  whatsappLink,
  type MarketingPlan,
} from '@/content/marketing';
import { DEFAULT_SITE_OFFER, formatPlanPrice, type SiteOffer } from '@/domain/billing/site-offer';
import { useSelection } from './plan-selection';
import { formatAttribution, readAttribution, trackMarketingEvent } from '@/lib/marketing/analytics';

const SEGMENT_OPTIONS = [
  'Hamburgueria',
  'Pizzaria',
  'Açaí e sorvete',
  'Marmitaria ou restaurante',
  'Lanchonete ou padaria',
  'Bar ou petiscaria',
  'Doces e confeitaria',
  'Outro',
] as const;

const SALES_CHANNEL_OPTIONS = [
  'Pelo WhatsApp',
  'Pelo iFood ou outro aplicativo',
  'No balcão ou no salão',
  'Ainda não vendo',
] as const;

export interface LeadFormValues {
  name: string;
  storeName: string;
  city: string;
  segment: string;
  channels: string[];
  plan: MarketingPlan['slug'];
}

export function buildLeadMessage(
  values: LeadFormValues,
  monthlySavings?: number | null,
  origin?: string | null,
  offer: SiteOffer = DEFAULT_SITE_OFFER,
) {
  const plan = findMarketingPlan(values.plan, offer.prices);
  const lines = [
    `Olá! Quero minha loja no ${MERCHANT_BRAND_NAME} e começar com ${trialLabel(offer)}.`,
    '',
    `Nome: ${values.name.trim()}`,
    `Estabelecimento: ${values.storeName.trim()}`,
    `Cidade: ${values.city.trim()}`,
    `Tipo: ${values.segment}`,
  ];
  if (values.channels.length > 0) lines.push(`Vendo hoje: ${values.channels.join(', ')}`);
  lines.push(`Plano de interesse: ${plan.name} (${formatPlanPrice(plan.monthlyPriceCents)}/mês)`);
  if (monthlySavings && monthlySavings > 0) {
    lines.push(
      `Economia estimada na calculadora: ${formatBRL(monthlySavings, { cents: false })}/mês`,
    );
  }
  if (origin) lines.push(`Como conheci: ${origin}`);
  return lines.join('\n');
}

const selectClass =
  'border-border bg-surface text-text-primary focus-visible:ring-brand-500 flex h-11 w-full rounded-lg border px-3 text-sm focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none';

export function LeadForm({
  defaultPlan,
  monthlySavings,
}: {
  defaultPlan: MarketingPlan['slug'];
  monthlySavings?: number | null;
}) {
  const { plans, offer } = useSelection();
  const ids = {
    name: useId(),
    storeName: useId(),
    city: useId(),
    segment: useId(),
    plan: useId(),
  };
  const [values, setValues] = useState<LeadFormValues>({
    name: '',
    storeName: '',
    city: '',
    segment: SEGMENT_OPTIONS[0],
    channels: [],
    plan: defaultPlan,
  });
  const [sentLink, setSentLink] = useState<string | null>(null);

  function update<K extends keyof LeadFormValues>(key: K, value: LeadFormValues[K]) {
    setValues((current) => ({ ...current, [key]: value }));
  }

  function toggleChannel(channel: string) {
    setValues((current) => ({
      ...current,
      channels: current.channels.includes(channel)
        ? current.channels.filter((item) => item !== channel)
        : [...current.channels, channel],
    }));
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const origin = formatAttribution(readAttribution());
    const link = whatsappLink(buildLeadMessage(values, monthlySavings, origin, offer));
    trackMarketingEvent('lead_whatsapp', { plan: values.plan, segment: values.segment });
    setSentLink(link);
    window.open(link, '_blank', 'noopener,noreferrer');
  }

  if (sentLink) {
    return (
      <div className="text-center" role="status">
        <span className="bg-success-light text-success mx-auto flex h-14 w-14 items-center justify-center rounded-full">
          <MessageCircle className="h-7 w-7" aria-hidden="true" />
        </span>
        <h2 className="font-display mt-5 text-2xl font-bold">Agora é só enviar no WhatsApp</h2>
        <p className="text-text-secondary mt-2 leading-7">
          Abrimos uma conversa com a sua mensagem pronta. Envie por lá e a gente responde para
          colocar sua loja no ar.
        </p>
        <a
          href={sentLink}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-6 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#1f8f4e] px-5 font-semibold text-white transition-colors hover:bg-[#1a7a43]"
        >
          <MessageCircle className="h-5 w-5" aria-hidden="true" />
          Abrir o WhatsApp de novo
          <span className="sr-only">(abre em nova aba)</span>
        </a>
        <button
          type="button"
          onClick={() => setSentLink(null)}
          className="text-text-secondary hover:text-text-primary mt-3 min-h-11 text-sm underline-offset-4 hover:underline"
        >
          Corrigir meus dados
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <div className="grid gap-5 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor={ids.name}>Seu nome</Label>
          <Input
            id={ids.name}
            name="name"
            autoComplete="name"
            required
            maxLength={80}
            value={values.name}
            onChange={(event) => update('name', event.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor={ids.storeName}>Nome do estabelecimento</Label>
          <Input
            id={ids.storeName}
            name="storeName"
            autoComplete="organization"
            required
            maxLength={80}
            value={values.storeName}
            onChange={(event) => update('storeName', event.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor={ids.city}>Cidade e estado</Label>
          <Input
            id={ids.city}
            name="city"
            autoComplete="address-level2"
            placeholder="Ex.: Aracaju, SE"
            required
            maxLength={80}
            value={values.city}
            onChange={(event) => update('city', event.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor={ids.segment}>Tipo de negócio</Label>
          <select
            id={ids.segment}
            name="segment"
            className={selectClass}
            value={values.segment}
            onChange={(event) => update('segment', event.target.value)}
          >
            {SEGMENT_OPTIONS.map((option) => (
              <option key={option}>{option}</option>
            ))}
          </select>
        </div>
      </div>

      <fieldset>
        <legend className="text-text-primary text-sm font-medium">
          Como você vende hoje? <span className="text-text-muted font-normal">(opcional)</span>
        </legend>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {SALES_CHANNEL_OPTIONS.map((channel) => (
            <label
              key={channel}
              className="border-border has-[:checked]:border-brand-600 has-[:checked]:bg-brand-50 flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border px-3 text-sm transition-colors"
            >
              <input
                type="checkbox"
                name="channels"
                value={channel}
                checked={values.channels.includes(channel)}
                onChange={() => toggleChannel(channel)}
                className="accent-brand-600 h-4 w-4"
              />
              {channel}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="space-y-2">
        <Label htmlFor={ids.plan}>Plano de interesse</Label>
        <select
          id={ids.plan}
          name="plan"
          className={selectClass}
          value={values.plan}
          onChange={(event) => update('plan', event.target.value as MarketingPlan['slug'])}
        >
          {plans.map((plan) => (
            <option key={plan.slug} value={plan.slug}>
              {plan.name} · {formatPlanPrice(plan.monthlyPriceCents)}/mês
            </option>
          ))}
        </select>
      </div>

      <button
        type="submit"
        className="bg-brand-600 hover:bg-brand-700 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl px-6 text-base font-semibold text-white shadow-[0_8px_20px_-8px_rgb(194_65_12/0.6)] transition-colors"
      >
        <MessageCircle className="h-5 w-5" aria-hidden="true" />
        Continuar no WhatsApp
      </button>
      <p className="text-text-muted text-center text-xs leading-5">
        Seus dados não ficam salvos no site: eles só montam a mensagem que você envia pelo WhatsApp.
      </p>
    </form>
  );
}
