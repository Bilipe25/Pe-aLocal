import type { MarketingPlan } from '@/content/marketing';

/**
 * Páginas por segmento (`/para/[segmento]`).
 *
 * Cada recurso citado aqui precisa existir no produto e estar no plano indicado.
 * Não prometer o que o PedidoLocal não faz (ex.: preço automático de pizza meio a meio).
 */
export interface MarketingSegment {
  slug: string;
  /** Nome no plural, usado em títulos ("hamburguerias"). */
  plural: string;
  /** Nome no singular, usado em cards e no rodapé ("Hamburgueria"). */
  name: string;
  title: string;
  /** `{teste}` vira o prazo atual ("30 dias grátis"). */
  description: string;
  intro: string;
  /** Plano sugerido para esse tipo de operação. */
  recommendedPlan: MarketingPlan['slug'];
  highlights: readonly { title: string; text: string; plan: MarketingPlan['slug'] }[];
  faq: readonly { question: string; answer: string }[];
}

export const MARKETING_SEGMENTS: readonly MarketingSegment[] = [
  {
    slug: 'hamburgueria',
    name: 'Hamburgueria',
    plural: 'hamburguerias',
    title: 'Cardápio digital para hamburgueria, sem comissão por pedido',
    description:
      'Receba pedidos de hambúrguer pelo celular com adicionais, combos, Pix e entrega por bairro. Mensalidade fixa e {teste}.',
    intro:
      'Ponto da carne, bacon extra, combo com fritas e refri: o cliente monta o lanche no celular e o pedido chega certinho no seu painel.',
    recommendedPlan: 'profissional',
    highlights: [
      {
        title: 'Adicionais do jeito da casa',
        text: 'Grupos de opções com mínimo e máximo de escolhas: ponto da carne, molhos, extras pagos e itens para retirar.',
        plan: 'essencial',
      },
      {
        title: 'Combos que aumentam o ticket',
        text: 'Monte combos de lanche, acompanhamento e bebida e destaque promoções no cardápio.',
        plan: 'profissional',
      },
      {
        title: 'Cozinha organizada no pico',
        text: 'A tela da cozinha (KDS) mostra o que entrou, o que está na chapa e o que já pode sair.',
        plan: 'profissional',
      },
      {
        title: 'Entrega por bairro',
        text: 'Defina os bairros ou regiões atendidos e a taxa de cada um. Retirada no balcão também.',
        plan: 'essencial',
      },
    ],
    faq: [
      {
        question: 'Consigo cobrar por adicional, como bacon ou queijo extra?',
        answer:
          'Sim. Cada opção pode ter preço próprio e você define quantas o cliente pode escolher em cada grupo.',
      },
      {
        question: 'Dá para usar junto com o iFood?',
        answer:
          'Dá, e recomendamos. Use o aplicativo para ser encontrado e o seu link para o cliente que já conhece você pedir de novo, sem comissão.',
      },
    ],
  },
  {
    slug: 'pizzaria',
    name: 'Pizzaria',
    plural: 'pizzarias',
    title: 'Cardápio digital para pizzaria, sem comissão por pedido',
    description:
      'Pedidos de pizza pelo celular com tamanhos, bordas e adicionais, Pix, entrega por bairro e pedidos agendados. Teste {teste}.',
    intro:
      'Tamanho, borda recheada, sabor e bebida: o cliente escolhe tudo no celular e você recebe o pedido completo, sem ditado no telefone.',
    recommendedPlan: 'profissional',
    highlights: [
      {
        title: 'Tamanhos, bordas e sabores',
        text: 'Monte grupos de opções com preço por item e limite de escolhas para cada pizza.',
        plan: 'essencial',
      },
      {
        title: 'Pedidos agendados',
        text: 'O cliente marca o horário da pizza de sábado à noite e você se organiza antes do pico.',
        plan: 'essencial',
      },
      {
        title: 'Pix automático',
        text: 'Com o Mercado Pago, o pagamento é confirmado sozinho e o pedido já entra pago.',
        plan: 'profissional',
      },
      {
        title: 'Tela da cozinha',
        text: 'O forno vê a fila em tempo real, na ordem certa, do aceite ao pedido pronto.',
        plan: 'profissional',
      },
    ],
    faq: [
      {
        question: 'Consigo cadastrar bordas e tamanhos com preços diferentes?',
        answer:
          'Sim. Cada opção tem seu próprio preço e você define o mínimo e o máximo de escolhas em cada grupo.',
      },
      {
        question: 'Quem faz a entrega?',
        answer:
          'Você ou seus entregadores. Você define os bairros atendidos e a taxa de cada um, e pode oferecer retirada.',
      },
    ],
  },
  {
    slug: 'acai-e-sorvete',
    name: 'Açaí e sorvete',
    plural: 'açaiterias e sorveterias',
    title: 'Cardápio digital para açaí e sorvete, sem comissão por pedido',
    description:
      'O cliente monta o copo de açaí no celular, com complementos e coberturas, e paga no Pix. Mensalidade fixa e {teste}.',
    intro:
      'Tamanho do copo, complementos grátis, adicionais pagos e cobertura: o cliente monta o açaí sozinho e você recebe tudo anotado.',
    recommendedPlan: 'essencial',
    highlights: [
      {
        title: 'Monte seu açaí',
        text: 'Grupos de complementos com quantidade mínima e máxima, e adicionais com preço próprio.',
        plan: 'essencial',
      },
      {
        title: 'Cupons de desconto',
        text: 'Crie cupons para a primeira compra ou para movimentar a tarde mais fraca.',
        plan: 'essencial',
      },
      {
        title: 'Pix direto na sua chave',
        text: 'Receba sem taxa no Pix da loja, ou ative o Pix automático com o Mercado Pago.',
        plan: 'essencial',
      },
      {
        title: 'Programa de fidelidade',
        text: 'Recompense quem volta sempre, com regras definidas por você.',
        plan: 'completo',
      },
    ],
    faq: [
      {
        question: 'Posso limitar quantos complementos grátis o cliente escolhe?',
        answer:
          'Pode. Em cada grupo você define o mínimo e o máximo de escolhas e o preço de cada opção.',
      },
      {
        question: 'Meu cliente precisa baixar aplicativo?',
        answer: 'Não. A loja é um link que abre direto no navegador do celular.',
      },
    ],
  },
  {
    slug: 'marmitaria-e-restaurante',
    name: 'Marmitaria e restaurante',
    plural: 'marmitarias e restaurantes',
    title: 'Cardápio digital para marmitaria e restaurante, sem comissão',
    description:
      'Pedidos de marmita e almoço pelo celular, com pedidos agendados, mesas com QR Code e PDV de balcão. Teste {teste}.',
    intro:
      'Almoço tem hora certa. Receba os pedidos antes do meio-dia, organize a produção e atenda salão e entrega no mesmo painel.',
    recommendedPlan: 'profissional',
    highlights: [
      {
        title: 'Pedidos agendados para o almoço',
        text: 'O cliente escolhe o horário e você prepara a produção sabendo quanto vai sair.',
        plan: 'essencial',
      },
      {
        title: 'Mesas com QR Code',
        text: 'No salão, o cliente pede pela mesa e o pedido vai direto para a cozinha.',
        plan: 'profissional',
      },
      {
        title: 'PDV de balcão',
        text: 'A equipe lança pedidos de balcão, telefone e mesa no mesmo lugar dos pedidos online.',
        plan: 'profissional',
      },
      {
        title: 'Relatórios de vendas',
        text: 'Veja o que mais sai e quanto vendeu em cada dia.',
        plan: 'profissional',
      },
    ],
    faq: [
      {
        question: 'Consigo mudar o cardápio do dia?',
        answer:
          'Sim. Você ativa e desativa pratos pelo painel, e pode marcar um item como esgotado na hora.',
      },
      {
        question: 'Funciona para salão e entrega ao mesmo tempo?',
        answer:
          'Funciona. No Profissional, pedidos de mesa, balcão e entrega aparecem no mesmo painel.',
      },
    ],
  },
  {
    slug: 'lanchonete-e-padaria',
    name: 'Lanchonete e padaria',
    plural: 'lanchonetes e padarias',
    title: 'Cardápio digital para lanchonete e padaria, sem comissão',
    description:
      'Encomendas e pedidos pelo celular, com retirada no balcão, Pix e pedidos agendados. Mensalidade fixa e {teste}.',
    intro:
      'Do café da manhã à encomenda de salgados: o cliente pede pelo link, escolhe a hora de retirar e paga no Pix.',
    recommendedPlan: 'essencial',
    highlights: [
      {
        title: 'Encomendas com horário',
        text: 'Pedidos agendados para retirar ou receber no horário escolhido pelo cliente.',
        plan: 'essencial',
      },
      {
        title: 'Retirada no balcão',
        text: 'O cliente pede antes e só passa para buscar, sem fila.',
        plan: 'essencial',
      },
      {
        title: 'Itens esgotados na hora',
        text: 'Acabou o pão de queijo? Marque como esgotado e ele some do pedido na hora.',
        plan: 'essencial',
      },
      {
        title: 'PDV de balcão',
        text: 'Registre as vendas do balcão no mesmo sistema dos pedidos online.',
        plan: 'profissional',
      },
    ],
    faq: [
      {
        question: 'Posso receber encomendas para outro dia?',
        answer:
          'Pode. Nos pedidos agendados você define com quantos dias de antecedência o cliente pode marcar.',
      },
      {
        question: 'Tem taxa por pedido?',
        answer: 'Não. Você paga só a mensalidade do plano, venda quanto vender.',
      },
    ],
  },
  {
    slug: 'bar-e-petiscaria',
    name: 'Bar e petiscaria',
    plural: 'bares e petiscarias',
    title: 'Cardápio digital para bar e petiscaria, com pedido na mesa',
    description:
      'Cardápio com QR Code na mesa, pedidos de petiscos para entrega e tela da cozinha. Sem comissão e com {teste}.',
    intro:
      'O cliente pede a próxima porção pelo QR Code da mesa, sem esperar o garçom, e a cozinha recebe na hora.',
    recommendedPlan: 'profissional',
    highlights: [
      {
        title: 'Pedido pelo QR Code da mesa',
        text: 'Cada mesa tem seu código. O pedido entra identificado e vai para a cozinha.',
        plan: 'profissional',
      },
      {
        title: 'Tela da cozinha',
        text: 'As porções aparecem em ordem para a cozinha, do aceite ao pronto.',
        plan: 'profissional',
      },
      {
        title: 'Entrega e retirada também',
        text: 'Os mesmos petiscos vendidos para entrega, com taxa por bairro.',
        plan: 'essencial',
      },
      {
        title: 'Alerta de pedido esperando',
        text: 'Pedido parado demais ganha destaque para ninguém ficar sem resposta.',
        plan: 'profissional',
      },
    ],
    faq: [
      {
        question: 'Preciso de garçom para lançar o pedido da mesa?',
        answer:
          'Não. O cliente pede pelo QR Code. Se preferir, a equipe também pode lançar pelo PDV.',
      },
      {
        question: 'Quanto custa?',
        answer:
          'As mesas com QR Code estão a partir do plano Profissional, com mensalidade fixa e sem comissão por pedido.',
      },
    ],
  },
] as const;

export function findMarketingSegment(slug: string | undefined | null) {
  return MARKETING_SEGMENTS.find((segment) => segment.slug === slug) ?? null;
}
