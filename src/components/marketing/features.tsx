import {
  BarChart3,
  Bell,
  CalendarClock,
  Check,
  CreditCard,
  Gift,
  Globe,
  MapPin,
  Palette,
  QrCode,
  Store,
  Ticket,
  UserRound,
} from 'lucide-react';

import { Container, SectionHeading } from './primitives';

type PlanBadge = 'Todos os planos' | 'Profissional' | 'Completo';

const SHOWCASE = [
  {
    eyebrow: 'Vender',
    title: 'Um cardápio que dá vontade de pedir.',
    text: 'Fotos grandes, busca, categorias, destaques e adicionais. O cliente monta o pedido sozinho, sem ficar trocando mensagem.',
    bullets: [
      'Visual com as cores e a logo da sua loja',
      'Entrega por bairro ou região, cada um com sua taxa',
      'Pedidos agendados para o horário que o cliente escolher',
    ],
    image: {
      src: '/marketing/loja-demo-celular.webp',
      srcSet: '/marketing/loja-demo-celular.webp 390w, /marketing/loja-demo-celular@2x.webp 780w',
      width: 390,
      height: 844,
      alt: 'Cardápio digital da loja de demonstração no celular.',
      kind: 'phone' as const,
    },
  },
  {
    eyebrow: 'Receber',
    title: 'Todos os pedidos em um painel só.',
    text: 'O pedido chega com alerta sonoro e notificação, mostra se já foi pago e o que precisa de atenção. Você acompanha o dia em tempo real.',
    bullets: [
      'Pix na sua chave ou automático com Mercado Pago',
      'PDV para pedidos de balcão e telefone',
      'Aviso quando um pedido está esperando demais',
    ],
    image: {
      src: '/marketing/painel-visao-geral.webp',
      srcSet:
        '/marketing/painel-visao-geral-sm.webp 720w, /marketing/painel-visao-geral.webp 1440w',
      width: 1440,
      height: 810,
      alt: 'Painel do PedidoLocal com a operação do dia: pedidos em preparo, vendas e ticket médio.',
      kind: 'screen' as const,
    },
  },
  {
    eyebrow: 'Preparar',
    title: 'A cozinha vê o pedido na hora certa.',
    text: 'A tela da cozinha organiza o que fazer, o que está em preparo e o que está pronto, com o tempo de cada pedido e as observações em destaque.',
    bullets: [
      'Funciona em qualquer tablet ou TV com navegador',
      'Observações do cliente em destaque',
      'Mesas com QR Code mandando pedido direto para a cozinha',
    ],
    image: {
      src: '/marketing/cozinha-kds.webp',
      srcSet: '/marketing/cozinha-kds-sm.webp 720w, /marketing/cozinha-kds.webp 1440w',
      width: 1440,
      height: 810,
      alt: 'Tela da cozinha com pedidos nas colunas a fazer, em preparo e prontos.',
      kind: 'screen' as const,
    },
  },
] as const;

const FEATURE_GRID: readonly {
  icon: typeof Store;
  title: string;
  text: string;
  plan: PlanBadge;
}[] = [
  {
    icon: Palette,
    title: 'Loja com a sua cara',
    text: 'Cores, logo, banners e layouts prontos.',
    plan: 'Todos os planos',
  },
  {
    icon: MapPin,
    title: 'Entrega por região',
    text: 'Bairros e taxas do seu jeito, ou retirada.',
    plan: 'Todos os planos',
  },
  {
    icon: CalendarClock,
    title: 'Pedidos agendados',
    text: 'Encomendas para o dia e a hora marcados.',
    plan: 'Todos os planos',
  },
  {
    icon: Ticket,
    title: 'Cupons',
    text: 'Descontos para trazer cliente de volta.',
    plan: 'Todos os planos',
  },
  {
    icon: Bell,
    title: 'Alertas de pedido',
    text: 'Som e notificação para não perder nada.',
    plan: 'Todos os planos',
  },
  {
    icon: CreditCard,
    title: 'Pix automático',
    text: 'Pagamento confirmado na hora, sem conferir extrato.',
    plan: 'Profissional',
  },
  {
    icon: QrCode,
    title: 'Mesas com QR Code',
    text: 'O cliente pede da mesa pelo celular.',
    plan: 'Profissional',
  },
  {
    icon: Store,
    title: 'PDV e cozinha',
    text: 'Balcão e tela da cozinha integrados.',
    plan: 'Profissional',
  },
  {
    icon: BarChart3,
    title: 'Relatórios',
    text: 'Vendas, produtos e horários que mais vendem.',
    plan: 'Profissional',
  },
  {
    icon: Gift,
    title: 'Fidelidade',
    text: 'A cada pedidos, um benefício para o cliente.',
    plan: 'Completo',
  },
  {
    icon: UserRound,
    title: 'Conta do cliente',
    text: 'Histórico, favoritos e o pedido de sempre.',
    plan: 'Completo',
  },
  {
    icon: Globe,
    title: 'Domínio próprio',
    text: 'Sua loja em www.sualoja.com.br, sem a nossa marca.',
    plan: 'Completo',
  },
];

function PlanTag({ plan }: { plan: PlanBadge }) {
  const style =
    plan === 'Todos os planos'
      ? 'bg-success-light text-success'
      : plan === 'Profissional'
        ? 'bg-info-light text-info'
        : 'bg-brand-50 text-brand-700';
  return (
    <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold whitespace-nowrap ${style}`}>
      {plan}
    </span>
  );
}

function ShowcaseImage({ image }: { image: (typeof SHOWCASE)[number]['image'] }) {
  if (image.kind === 'phone') {
    return (
      <div className="bg-kraft/60 flex justify-center rounded-3xl px-6 pt-10 sm:px-10">
        <div className="bg-tinta w-[240px] rounded-t-[2.5rem] p-2.5 pb-0 shadow-xl">
          <div className="max-h-[420px] overflow-hidden rounded-t-[2rem] bg-white">
            {/* eslint-disable-next-line @next/next/no-img-element -- captura estática com srcset próprio */}
            <img
              src={image.src}
              srcSet={image.srcSet}
              sizes="240px"
              width={image.width}
              height={image.height}
              alt={image.alt}
              loading="lazy"
              decoding="async"
              className="block h-auto w-full"
            />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-kraft/60 rounded-3xl p-3 sm:p-5">
      <div className="border-border overflow-hidden rounded-2xl border bg-white shadow-xl">
        <div
          aria-hidden="true"
          className="bg-surface-secondary flex items-center gap-1.5 px-4 py-2.5"
        >
          <span className="h-2.5 w-2.5 rounded-full bg-[#e5a39a]" />
          <span className="h-2.5 w-2.5 rounded-full bg-[#e9cf8f]" />
          <span className="h-2.5 w-2.5 rounded-full bg-[#9fcaa9]" />
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element -- captura estática com srcset próprio */}
        <img
          src={image.src}
          srcSet={image.srcSet}
          sizes="(min-width: 1024px) 560px, 92vw"
          width={image.width}
          height={image.height}
          alt={image.alt}
          loading="lazy"
          decoding="async"
          className="block h-auto w-full"
        />
      </div>
    </div>
  );
}

export function Features() {
  return (
    <section id="recursos" aria-labelledby="recursos-title" className="scroll-mt-20 py-20 sm:py-24">
      <Container>
        <SectionHeading
          id="recursos-title"
          eyebrow="Recursos"
          title="Tudo o que acontece entre o “tô com fome” e o “saiu pra entrega”."
          description="Cardápio, pagamento, balcão, salão e cozinha conversando entre si. Sem planilha, sem caderno e sem pedido perdido no WhatsApp."
        />

        <div className="mt-16 space-y-20 sm:space-y-24">
          {SHOWCASE.map((item, index) => (
            <article
              key={item.eyebrow}
              className="mk-reveal grid items-center gap-10 lg:grid-cols-2 lg:gap-16"
            >
              <div className={index % 2 === 1 ? 'lg:order-2' : undefined}>
                <p className="text-brand-600 font-mono text-sm font-bold">
                  #{String(index + 1).padStart(2, '0')} · {item.eyebrow}
                </p>
                <h3 className="font-display mt-3 text-3xl leading-tight font-bold tracking-[-0.015em] text-balance">
                  {item.title}
                </h3>
                <p className="text-text-secondary mt-4 text-lg leading-8">{item.text}</p>
                <ul className="mt-6 space-y-3">
                  {item.bullets.map((bullet) => (
                    <li key={bullet} className="flex items-start gap-3">
                      <Check
                        className="text-erva mt-1 h-4 w-4 shrink-0"
                        aria-hidden="true"
                        strokeWidth={2.5}
                      />
                      <span>{bullet}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="min-w-0">
                <ShowcaseImage image={item.image} />
              </div>
            </article>
          ))}
        </div>

        <div className="mt-24">
          <h3 className="font-display text-2xl font-bold">E muito mais, em cada plano</h3>
          <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURE_GRID.map(({ icon: Icon, title, text, plan }) => (
              <li
                key={title}
                className="mk-reveal border-border bg-surface flex gap-4 rounded-2xl border p-5"
              >
                <Icon
                  className="text-brand-600 mt-0.5 h-5 w-5 shrink-0"
                  aria-hidden="true"
                  strokeWidth={1.75}
                />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h4 className="font-semibold">{title}</h4>
                    <PlanTag plan={plan} />
                  </div>
                  <p className="text-text-secondary mt-1 text-sm leading-6">{text}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </Container>
    </section>
  );
}
