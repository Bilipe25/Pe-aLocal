import { MERCHANT_BRAND_NAME } from '@/lib/brand/merchant-brand';
import { formatTrialDays, type SiteOffer, type SitePlanPrices } from '@/domain/billing/site-offer';
import { STORE_PLANS, type StorePlanKey } from '@/domain/entitlements/plans';

// =============================================================================
// Conteúdo da página de vendas (home) do PedidoLocal
// =============================================================================
//
// Fonte única de textos e contatos da landing. Preço e dias de teste não ficam
// aqui: vêm de Configurações (`getSiteOffer`) e entram pelas funções abaixo.

export const MARKETING_WHATSAPP_NUMBER = '5579998601651';
export const MARKETING_WHATSAPP_DISPLAY = '(79) 99860-1651';

export const DEMO_STORE_SLUG = process.env.NEXT_PUBLIC_DEMO_STORE_SLUG ?? 'burger-do-ze';
export const DEMO_STORE_PATH = `/${encodeURIComponent(DEMO_STORE_SLUG)}`;

export function whatsappLink(message: string) {
  return `https://wa.me/${MARKETING_WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`;
}

export const WHATSAPP_DEFAULT_MESSAGE = `Olá! Vim pelo site do ${MERCHANT_BRAND_NAME} e quero saber mais sobre o cardápio digital.`;

export interface MarketingPlan {
  key: StorePlanKey;
  slug: 'essencial' | 'profissional' | 'completo';
  name: string;
  monthlyPriceCents: number;
  audience: string;
  highlight: boolean;
  includesLabel?: string;
  features: readonly string[];
}

const PLAN_CONTENT: readonly Omit<MarketingPlan, 'monthlyPriceCents'>[] = [
  {
    key: 'ESSENTIAL',
    slug: 'essencial',
    name: STORE_PLANS.ESSENTIAL.label,
    audience: 'Entrega, retirada e Pix direto na sua chave.',
    highlight: true,
    features: [
      'Cardápio digital com fotos, adicionais e categorias',
      'Pedidos de entrega e retirada',
      'Pix direto na sua chave',
      'Entrega por bairro ou região, com taxa',
      'Pedidos agendados',
      'Cupons de desconto',
      'Painel de pedidos com alerta e notificações',
      'Visual da loja com a sua cara',
    ],
  },
  {
    key: 'PROFESSIONAL',
    slug: 'profissional',
    name: STORE_PLANS.PROFESSIONAL.label,
    audience: 'Tudo do Essencial, mais mesas com QR Code, tela da cozinha e Pix automático.',
    highlight: false,
    includesLabel: 'Tudo do Essencial, mais:',
    features: [
      'Pix automático com Mercado Pago',
      'Tela da cozinha (KDS) em tempo real',
      'PDV de balcão',
      'Mesas com pedido por QR Code',
      'Combos e promoções',
      'Alerta de pedido esperando',
      'Relatórios de vendas',
    ],
  },
  {
    key: 'COMPLETE',
    slug: 'completo',
    name: STORE_PLANS.COMPLETE.label,
    audience: 'Tudo do Profissional, mais domínio próprio e programa de fidelidade.',
    highlight: false,
    includesLabel: 'Tudo do Profissional, mais:',
    features: [
      'Seu próprio domínio (www.sualoja.com.br)',
      'Loja sem a nossa marca',
      'Conta do cliente e histórico de pedidos',
      'Programa de fidelidade',
      'Clientes sumidos e ações de recompra',
    ],
  },
] as const;

export const DEFAULT_PLAN_SLUG = PLAN_CONTENT.find((plan) => plan.highlight)!.slug;

export function marketingPlans(prices: SitePlanPrices): MarketingPlan[] {
  return PLAN_CONTENT.map((plan) => ({ ...plan, monthlyPriceCents: prices[plan.key] }));
}

/** Plano pelo slug; sem slug ou com um desconhecido, o plano em destaque. */
export function findMarketingPlan(slug: string | undefined | null, prices: SitePlanPrices) {
  const plans = marketingPlans(prices);
  return (
    plans.find((plan) => plan.slug === slug) ??
    plans.find((plan) => plan.slug === DEFAULT_PLAN_SLUG)!
  );
}

/** "30 dias grátis". */
export function trialLabel({ trialDays }: Pick<SiteOffer, 'trialDays'>) {
  return `${formatTrialDays(trialDays)} grátis`;
}

export function formatBRL(value: number, options: { cents?: boolean } = {}) {
  const cents = options.cents ?? true;
  return value.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: cents ? 2 : 0,
    maximumFractionDigits: cents ? 2 : 0,
  });
}

export const faqItems = (trialDays: number): readonly { question: string; answer: string }[] => [
  {
    question: 'Vocês cobram comissão ou taxa por pedido?',
    answer:
      'Não. Você paga só a mensalidade do plano, venda 10 ou 1.000 pedidos. Se usar o Pix automático, o Mercado Pago cobra a taxa dele, sem nenhum acréscimo nosso. No Pix direto na sua chave, não há taxa nenhuma.',
  },
  {
    question: 'Como funciona o teste grátis?',
    answer: `Você usa o ${MERCHANT_BRAND_NAME} por ${formatTrialDays(trialDays)} sem pagar nada e sem cadastrar cartão. Se gostar, paga a primeira mensalidade e continua. Se não pagar, a loja só para de receber pedidos novos: o cardápio e os dados ficam guardados para quando você voltar.`,
  },
  {
    question: 'Meu cliente precisa baixar algum aplicativo?',
    answer:
      'Não. Sua loja é um link que abre direto no celular. Quem quiser pode adicionar o cardápio à tela inicial, como um aplicativo, sem passar por loja de apps.',
  },
  {
    question: 'Como eu recebo os pagamentos?',
    answer:
      'Você escolhe: Pix na sua própria chave (você confere e confirma o pedido) ou Pix automático pela sua conta do Mercado Pago, que confirma o pagamento sozinho. Dinheiro e cartão na entrega também podem ser aceitos.',
  },
  {
    question: 'Posso continuar no iFood e em outros aplicativos?',
    answer: `Pode, e recomendamos. Use o aplicativo para ser encontrado por clientes novos e o ${MERCHANT_BRAND_NAME} para quem já conhece você pedir de novo, direto e sem comissão.`,
  },
  {
    question: 'Quem faz a entrega?',
    answer:
      'Você ou seus entregadores. Você define os bairros ou regiões atendidos e a taxa de cada um, e também pode oferecer retirada no balcão.',
  },
  {
    question: 'Quanto tempo leva para minha loja ficar no ar?',
    answer:
      'Depois do cadastro, o que mais leva tempo é montar o cardápio. Com as fotos e os preços em mãos, dá para publicar no mesmo dia, e a gente ajuda pelo WhatsApp.',
  },
  {
    question: 'Funciona para atendimento na mesa?',
    answer:
      'Sim. No plano Profissional, cada mesa ganha um QR Code: o cliente pede pelo celular e o pedido vai direto para o painel e para a tela da cozinha.',
  },
  {
    question: 'Posso usar meu próprio domínio e tirar a marca de vocês?',
    answer:
      'Sim, no plano Completo. Sua loja pode ficar em um endereço como www.sualoja.com.br e sem a nossa marca.',
  },
  {
    question: 'Posso trocar de plano depois?',
    answer: 'Pode. Comece pelo plano que faz sentido hoje e mude quando a operação crescer.',
  },
  {
    question: 'Como funciona o suporte?',
    answer: `Por WhatsApp, com gente de verdade: ${MARKETING_WHATSAPP_DISPLAY}. A gente ajuda a configurar o cardápio, a entrega e o pagamento.`,
  },
];
