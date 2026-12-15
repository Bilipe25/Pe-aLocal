import {
  BadgeCheck,
  Bike,
  Cake,
  Check,
  ChefHat,
  Coffee,
  CookingPot,
  Headset,
  IceCreamCone,
  MessageCircle,
  Pizza,
  QrCode,
  Sandwich,
  Smartphone,
  UserRoundCheck,
  Wine,
  X,
} from 'lucide-react';
import Link from 'next/link';

import {
  DEMO_STORE_PATH,
  MARKETING_WHATSAPP_DISPLAY,
  TRIAL_LABEL,
  WHATSAPP_DEFAULT_MESSAGE,
  whatsappLink,
} from '@/content/marketing';

import { ArrowCta, Container, SectionHeading } from './primitives';

// ── Faixa de confiança ──────────────────────────────────────────────────────

const TRUST_ITEMS = [
  { icon: BadgeCheck, title: 'Pix automático', text: 'Confirmação na hora com Mercado Pago' },
  { icon: Smartphone, title: 'Sem baixar app', text: 'Seu cliente pede pelo link, no celular' },
  { icon: UserRoundCheck, title: 'O cliente é seu', text: 'Contato e histórico ficam com você' },
  { icon: Headset, title: 'Suporte humano', text: 'Atendimento de verdade no WhatsApp' },
] as const;

export function TrustStrip() {
  return (
    <section
      aria-label="Por que lojistas escolhem o PedidoLocal"
      className="border-border/70 border-y bg-white/60"
    >
      <Container>
        <ul className="grid grid-cols-2 gap-x-6 gap-y-6 py-8 lg:grid-cols-4">
          {TRUST_ITEMS.map(({ icon: Icon, title, text }) => (
            <li key={title} className="flex items-start gap-3">
              <span className="bg-kraft/70 text-brand-700 flex h-10 w-10 shrink-0 items-center justify-center rounded-full">
                <Icon className="h-5 w-5" aria-hidden="true" strokeWidth={1.75} />
              </span>
              <span>
                <span className="text-text-primary block text-sm font-semibold">{title}</span>
                <span className="text-text-secondary mt-0.5 block text-sm leading-5">{text}</span>
              </span>
            </li>
          ))}
        </ul>
      </Container>
    </section>
  );
}

// ── Problema: a conta da comissão ───────────────────────────────────────────

function ReceiptRow({
  label,
  value,
  tone = 'default',
}: {
  label: string;
  value: string;
  tone?: 'default' | 'loss' | 'total' | 'gain';
}) {
  const valueClass =
    tone === 'loss'
      ? 'text-error'
      : tone === 'gain'
        ? 'text-erva'
        : tone === 'total'
          ? 'text-tinta'
          : 'text-tinta/80';
  return (
    <div className="flex items-baseline justify-between gap-4 py-1.5">
      <dt className={tone === 'total' || tone === 'gain' ? 'font-semibold' : 'text-tinta/75'}>
        {label}
      </dt>
      <dd
        className={`font-mono font-bold whitespace-nowrap ${valueClass} ${tone === 'total' || tone === 'gain' ? 'text-xl' : ''}`}
      >
        {value}
      </dd>
    </div>
  );
}

export function Problem() {
  return (
    <section aria-labelledby="problema-title" className="py-20 sm:py-24">
      <Container className="grid items-center gap-12 lg:grid-cols-2 lg:gap-16">
        <div>
          <SectionHeading
            id="problema-title"
            eyebrow="A conta que ninguém mostra"
            title="A cada R$ 100 vendidos no aplicativo, até R$ 27 ficam pelo caminho."
            description="Comissão, taxa de pagamento online e mensalidade. E o pior: o cliente que você conquistou continua sendo do aplicativo, cercado de concorrentes na mesma tela."
          />
          <ul className="mt-8 space-y-3">
            {[
              'Você não fica com o contato de quem compra',
              'Seu preço precisa subir para cobrir a comissão',
              'Na hora de pedir de novo, o cliente vê outras lojas primeiro',
            ].map((item) => (
              <li key={item} className="text-text-secondary flex items-start gap-3">
                <span className="bg-error-light text-error mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full">
                  <X className="h-3.5 w-3.5" aria-hidden="true" strokeWidth={2.5} />
                </span>
                {item}
              </li>
            ))}
          </ul>
          <a
            href="#economia"
            className="text-brand-600 hover:text-brand-700 mt-8 inline-flex min-h-11 items-center gap-1 font-semibold underline-offset-4 hover:underline"
          >
            Calcule quanto você paga hoje <span aria-hidden="true">→</span>
          </a>
        </div>

        <div className="mk-reveal grid gap-5 sm:grid-cols-2">
          <figure className="mk-ticket bg-kraft text-tinta rounded-t-2xl p-5 shadow-md">
            <figcaption className="text-tinta/70 text-xs font-bold tracking-wide uppercase">
              Pedido no aplicativo*
            </figcaption>
            <dl className="mt-3 text-sm">
              <ReceiptRow label="Pedido" value="R$ 100,00" />
              <ReceiptRow label="Comissão (23%)" value="− R$ 23,00" tone="loss" />
              <ReceiptRow label="Pagamento online" value="− R$ 3,20" tone="loss" />
              <div className="mk-dashed text-tinta my-2" />
              <ReceiptRow label="Sobra para você" value="R$ 73,80" tone="total" />
            </dl>
          </figure>

          <figure className="mk-ticket border-erva/30 bg-success-light text-tinta rounded-t-2xl border p-5 shadow-md">
            <figcaption className="text-erva text-xs font-bold tracking-wide uppercase">
              Pedido no seu canal
            </figcaption>
            <dl className="mt-3 text-sm">
              <ReceiptRow label="Pedido" value="R$ 100,00" />
              <ReceiptRow label="Comissão" value="R$ 0,00" />
              <ReceiptRow label="Pix na sua chave" value="R$ 0,00" />
              <div className="mk-dashed text-tinta my-2" />
              <ReceiptRow label="Sobra para você" value="R$ 100,00" tone="gain" />
            </dl>
          </figure>

          <p className="text-text-muted text-xs leading-5 sm:col-span-2">
            * Exemplo com plano de marketplace em que o aplicativo faz a entrega (comissão de ~23% +
            ~3,2% de pagamento online, valores divulgados em 2026). Taxas variam por plano e região.
            No seu canal, a entrega é sua e você paga só a mensalidade fixa do PedidoLocal.
          </p>
        </div>
      </Container>
    </section>
  );
}

// ── Como funciona ───────────────────────────────────────────────────────────

const STEPS = [
  {
    number: '01',
    title: 'Monte seu cardápio',
    text: 'Cadastre produtos, fotos, adicionais e horários. Escolha o visual da loja com as suas cores.',
  },
  {
    number: '02',
    title: 'Divulgue seu link',
    text: 'Coloque no Instagram, no status do WhatsApp, na sacola e na mesa com QR Code.',
  },
  {
    number: '03',
    title: 'Receba e prepare',
    text: 'O pedido chega no painel com alerta, já pago no Pix, e segue para a tela da cozinha.',
  },
] as const;

export function HowItWorks() {
  return (
    <section
      id="como-funciona"
      aria-labelledby="como-funciona-title"
      className="bg-surface-secondary scroll-mt-20 py-20 sm:py-24"
    >
      <Container>
        <SectionHeading
          id="como-funciona-title"
          eyebrow="Como funciona"
          title="Sua loja no ar no mesmo dia."
          description="Sem instalar nada e sem precisar entender de tecnologia. Se travar em alguma etapa, a gente ajuda pelo WhatsApp."
        />
        <ol className="mt-12 grid gap-5 md:grid-cols-3">
          {STEPS.map((step) => (
            <li
              key={step.number}
              className="mk-reveal border-border bg-surface relative rounded-2xl border p-6 shadow-sm"
            >
              <span className="text-brand-600 font-mono text-sm font-bold">#{step.number}</span>
              <h3 className="font-display mt-4 text-xl font-bold">{step.title}</h3>
              <p className="text-text-secondary mt-2 leading-7">{step.text}</p>
            </li>
          ))}
        </ol>
      </Container>
    </section>
  );
}

// ── Para quem é ─────────────────────────────────────────────────────────────

const SEGMENTS = [
  { icon: Sandwich, name: 'Hamburgueria', text: 'Adicionais, ponto da carne e combos com batata.' },
  { icon: Pizza, name: 'Pizzaria', text: 'Tamanhos, bordas e sabores como opções do produto.' },
  {
    icon: IceCreamCone,
    name: 'Açaí e sorvete',
    text: 'Monte o copo com complementos e limites por item.',
  },
  {
    icon: CookingPot,
    name: 'Marmitaria e restaurante',
    text: 'Cardápio do dia, retirada e pedidos agendados.',
  },
  {
    icon: Coffee,
    name: 'Lanchonete e padaria',
    text: 'Balcão com PDV e encomendas com horário marcado.',
  },
  {
    icon: Wine,
    name: 'Bar e petiscaria',
    text: 'Mesas com QR Code e pedidos direto para a cozinha.',
  },
  {
    icon: Cake,
    name: 'Doces e confeitaria',
    text: 'Encomendas agendadas e Pix confirmado na hora.',
  },
  {
    icon: Bike,
    name: 'Delivery próprio',
    text: 'Taxa por bairro e acompanhamento do pedido pelo cliente.',
  },
] as const;

export function Segments() {
  return (
    <section aria-labelledby="segmentos-title" className="py-20 sm:py-24">
      <Container>
        <SectionHeading
          id="segmentos-title"
          eyebrow="Para quem é"
          title="Feito para a cozinha do bairro."
          description="Do food truck ao restaurante com salão: o PedidoLocal se adapta ao jeito que você já trabalha."
        />
        <ul className="mt-12 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          {SEGMENTS.map(({ icon: Icon, name, text }) => (
            <li
              key={name}
              className="mk-reveal border-border bg-surface hover:border-brand-200 rounded-2xl border p-4 transition-colors sm:p-5"
            >
              <Icon className="text-brand-600 h-6 w-6" aria-hidden="true" strokeWidth={1.75} />
              <h3 className="mt-3 text-sm font-semibold sm:mt-4 sm:text-base">{name}</h3>
              <p className="text-text-secondary mt-1 hidden text-sm leading-6 sm:block">{text}</p>
            </li>
          ))}
        </ul>
      </Container>
    </section>
  );
}

// ── Canal próprio vs. aplicativo ────────────────────────────────────────────

const COMPARISON_ROWS = [
  { topic: 'Comissão por pedido', app: 'De 12% a 27%', own: 'Zero' },
  { topic: 'Contato do cliente', app: 'Fica com o aplicativo', own: 'Fica com você' },
  { topic: 'Na hora de pedir de novo', app: 'Concorrentes na mesma tela', own: 'Só a sua loja' },
  { topic: 'Sua marca e suas cores', app: 'Padrão do aplicativo', own: 'Do seu jeito' },
  { topic: 'Promoções e fidelidade', app: 'Regras do aplicativo', own: 'Você decide' },
  { topic: 'Clientes novos', app: 'Ajuda a ser descoberto', own: 'Vem de quem já te conhece' },
] as const;

export function Comparison() {
  return (
    <section aria-labelledby="comparacao-title" className="bg-tinta text-papel py-20 sm:py-24">
      <Container>
        <SectionHeading
          id="comparacao-title"
          tone="dark"
          eyebrow="Canal próprio"
          title="Use os dois. Mas faça o cliente voltar pelo seu canal."
          description="O aplicativo é ótimo para ser descoberto. Quem já gostou da sua comida pode pedir direto, e aí cada pedido rende mais."
        />

        <ul className="mt-10 space-y-3 md:hidden">
          {COMPARISON_ROWS.map((row) => (
            <li key={row.topic} className="rounded-2xl border border-white/10 bg-white/5 p-4">
              <p className="text-papel font-semibold">{row.topic}</p>
              <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
                <div>
                  <dt className="text-papel/60 text-xs">No aplicativo</dt>
                  <dd className="text-papel/80 mt-0.5">{row.app}</dd>
                </div>
                <div>
                  <dt className="text-brand-300 text-xs font-semibold">No seu canal</dt>
                  <dd className="text-papel mt-0.5 flex items-start gap-1.5 font-semibold">
                    <Check
                      className="mt-0.5 h-4 w-4 shrink-0 text-[#7fc59b]"
                      aria-hidden="true"
                      strokeWidth={2.5}
                    />
                    {row.own}
                  </dd>
                </div>
              </dl>
            </li>
          ))}
        </ul>

        <div className="mk-reveal mt-12 hidden overflow-x-auto rounded-2xl border border-white/10 md:block">
          <table className="w-full min-w-[36rem] text-left text-sm sm:text-base">
            <caption className="sr-only">
              Comparação entre vender pelo aplicativo e pelo seu canal
            </caption>
            <thead>
              <tr className="border-b border-white/10 bg-white/5">
                <th scope="col" className="text-papel/70 px-5 py-4 font-medium">
                  &nbsp;
                </th>
                <th scope="col" className="text-papel/70 px-5 py-4 font-semibold">
                  No aplicativo
                </th>
                <th scope="col" className="text-brand-300 px-5 py-4 font-semibold">
                  No seu canal com o PedidoLocal
                </th>
              </tr>
            </thead>
            <tbody>
              {COMPARISON_ROWS.map((row) => (
                <tr key={row.topic} className="border-b border-white/10 last:border-b-0">
                  <th scope="row" className="text-papel px-5 py-4 font-semibold">
                    {row.topic}
                  </th>
                  <td className="text-papel/70 px-5 py-4">{row.app}</td>
                  <td className="text-papel px-5 py-4">
                    <span className="inline-flex items-center gap-2">
                      <Check
                        className="h-4 w-4 shrink-0 text-[#7fc59b]"
                        aria-hidden="true"
                        strokeWidth={2.5}
                      />
                      {row.own}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Container>
    </section>
  );
}

// ── Implantação e suporte ───────────────────────────────────────────────────

export function Support() {
  return (
    <section aria-labelledby="suporte-title" className="py-20 sm:py-24">
      <Container className="grid items-center gap-10 lg:grid-cols-[1.1fr_0.9fr]">
        <div>
          <SectionHeading
            id="suporte-title"
            eyebrow="Suporte"
            title="Você não fica sozinho."
            description="Nada de robô nem central que não responde. Quem atende entende de cardápio, de entrega e de correria de sexta à noite."
          />
          <ul className="mt-8 grid gap-4 sm:grid-cols-2">
            {[
              {
                icon: MessageCircle,
                title: 'WhatsApp com gente',
                text: 'Tire dúvidas com quem conhece o sistema.',
              },
              {
                icon: ChefHat,
                title: 'Ajuda para começar',
                text: 'A gente orienta a montar cardápio, entrega e Pix.',
              },
              {
                icon: QrCode,
                title: 'Pronto para divulgar',
                text: 'Link e QR Code da loja para Instagram e mesas.',
              },
              {
                icon: Smartphone,
                title: 'Funciona no celular',
                text: 'Painel e cozinha no navegador, sem instalar nada.',
              },
            ].map(({ icon: Icon, title, text }) => (
              <li key={title} className="flex items-start gap-3">
                <span className="bg-kraft/70 text-brand-700 flex h-10 w-10 shrink-0 items-center justify-center rounded-full">
                  <Icon className="h-5 w-5" aria-hidden="true" strokeWidth={1.75} />
                </span>
                <span>
                  <span className="block font-semibold">{title}</span>
                  <span className="text-text-secondary mt-0.5 block text-sm leading-6">{text}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div className="mk-reveal mk-ticket bg-kraft text-tinta rounded-t-3xl p-7 shadow-md sm:p-8">
          <p className="text-tinta/70 text-xs font-bold tracking-wide uppercase">
            Fale com a gente
          </p>
          <p className="font-display mt-3 text-2xl font-bold">Ficou alguma dúvida?</p>
          <p className="text-tinta/80 mt-2 leading-7">
            Chama no WhatsApp e conte como funciona a sua loja. A gente mostra o sistema e ajuda a
            escolher o plano.
          </p>
          <p className="mt-5 font-mono text-lg font-bold">{MARKETING_WHATSAPP_DISPLAY}</p>
          <a
            href={whatsappLink(WHATSAPP_DEFAULT_MESSAGE)}
            data-track="whatsapp_click"
            data-track-location="suporte"
            target="_blank"
            rel="noopener noreferrer"
            className="bg-tinta text-papel hover:bg-tinta/90 mt-6 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl px-5 font-semibold transition-colors"
          >
            <MessageCircle className="h-5 w-5" aria-hidden="true" />
            Falar no WhatsApp
            <span className="sr-only">(abre em nova aba)</span>
          </a>
        </div>
      </Container>
    </section>
  );
}

// ── CTA final ───────────────────────────────────────────────────────────────

export function FinalCta() {
  return (
    <section aria-labelledby="cta-final-title" className="px-5 py-20 sm:px-6 sm:py-24">
      <div className="bg-tinta text-papel relative mx-auto max-w-6xl overflow-hidden rounded-[2rem] px-6 py-16 text-center sm:px-12 sm:py-20">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(50%_60%_at_50%_0%,rgb(217_72_15/0.35),transparent_70%)]"
        />
        <div className="relative">
          <h2
            id="cta-final-title"
            className="font-display mx-auto max-w-3xl text-4xl leading-[1.05] font-bold tracking-[-0.02em] text-balance sm:text-5xl"
          >
            O cliente é seu. O lucro também.
          </h2>
          <p className="text-papel/75 mx-auto mt-5 max-w-xl text-lg leading-8">
            Comece hoje com {TRIAL_LABEL.toLowerCase()}, sem cartão e sem comissão por pedido.
          </p>
          <div className="mt-9 flex flex-col justify-center gap-3 sm:flex-row">
            <ArrowCta href="/comecar" trackLocation="cta_final">
              Quero minha loja
            </ArrowCta>
            <Link
              href={DEMO_STORE_PATH}
              data-track="demo_click"
              data-track-location="cta_final"
              className="text-papel inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-white/25 px-6 py-3 text-base font-semibold transition-colors hover:border-white/40 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white"
            >
              Ver uma loja funcionando
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
