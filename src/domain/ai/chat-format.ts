// =============================================================================
// Texto do assistente na tela: negrito, listas e atalhos para as telas
// =============================================================================
//
// A IA escreve um markdown bem limitado (só **negrito** e linhas "- "). Aqui ele
// vira blocos simples, sem HTML vindo do modelo, e as telas citadas ("na tela
// Relatórios") viram botões.

export interface RichInline {
  text: string;
  bold: boolean;
}

export type RichBlock =
  { type: 'paragraph'; parts: RichInline[] } | { type: 'list'; items: RichInline[][] };

function parseInline(line: string): RichInline[] {
  const parts: RichInline[] = [];
  const pattern = /\*\*(.+?)\*\*/g;
  let last = 0;
  for (const match of line.matchAll(pattern)) {
    if (match.index > last) parts.push({ text: line.slice(last, match.index), bold: false });
    parts.push({ text: match[1]!, bold: true });
    last = match.index + match[0].length;
  }
  // Durante o streaming pode sobrar um "**" sem par: não mostra os asteriscos.
  const rest = line.slice(last).replace(/\*\*/g, '');
  if (rest) parts.push({ text: rest, bold: false });
  return parts;
}

export function parseRichText(text: string): RichBlock[] {
  const blocks: RichBlock[] = [];
  let paragraph: string[] = [];
  let list: RichInline[][] = [];

  const flushParagraph = () => {
    if (paragraph.length)
      blocks.push({ type: 'paragraph', parts: parseInline(paragraph.join('\n')) });
    paragraph = [];
  };
  const flushList = () => {
    if (list.length) blocks.push({ type: 'list', items: list });
    list = [];
  };

  for (const raw of text.split('\n')) {
    const line = raw.trim();
    const item = /^[-•*]\s+(.*)$/.exec(line);
    if (item) {
      flushParagraph();
      list.push(parseInline(item[1]!));
    } else if (!line) {
      flushParagraph();
      flushList();
    } else {
      flushList();
      paragraph.push(line);
    }
  }
  flushParagraph();
  flushList();
  return blocks;
}

/** Texto já escrito que pode aparecer enquanto a resposta chega. */
export function visibleStreamText(raw: string): string {
  let text = raw.replace(/<think>[\s\S]*?<\/think>/gi, '');
  const openThink = text.search(/<think>/i);
  if (openThink >= 0) text = text.slice(0, openThink);
  // A etiqueta de ação (e o começo dela) não aparece para o lojista.
  const tag = text.indexOf('[[');
  if (tag >= 0) text = text.slice(0, tag);
  return text.replace(/\[$/, '').trimEnd();
}

export interface ScreenLink {
  label: string;
  href: string;
}

const SCREENS: Array<{ pattern: RegExp; label: string; href: string }> = [
  { pattern: /pedidos/, label: 'Pedidos', href: '/dashboard/orders' },
  { pattern: /relat[oó]rios?/, label: 'Relatórios', href: '/dashboard/reports' },
  { pattern: /cat[aá]logo|card[aá]pio/, label: 'Catálogo', href: '/dashboard/catalog' },
  { pattern: /clientes/, label: 'Clientes', href: '/dashboard/customers' },
  { pattern: /ofertas|promo[cç][oõ]es/, label: 'Ofertas', href: '/dashboard/offers' },
  { pattern: /cupons/, label: 'Cupons', href: '/dashboard/coupons' },
  { pattern: /fidelidade/, label: 'Fidelidade', href: '/dashboard/loyalty' },
];

/**
 * Telas do painel citadas na resposta ("na tela Relatórios"), na ordem em que
 * aparecem e sem repetir. A tela onde o lojista já está fica de fora.
 */
export function findScreenLinks(text: string, currentPath = ''): ScreenLink[] {
  const links: ScreenLink[] = [];
  const pattern = /\btelas?\s+(?:de\s+|do\s+|da\s+)?["“]?([A-Za-zÀ-ú]+)/gi;
  // A IA às vezes põe o nome da tela em negrito: "na tela **Relatórios**".
  for (const match of text.replace(/\*\*/g, '').matchAll(pattern)) {
    const word = match[1]!.toLocaleLowerCase('pt-BR');
    const screen = SCREENS.find((item) => item.pattern.test(word));
    if (!screen || links.some((link) => link.href === screen.href)) continue;
    if (currentPath && currentPath.startsWith(screen.href)) continue;
    links.push({ label: screen.label, href: screen.href });
  }
  return links.slice(0, 3);
}

const DEFAULT_SUGGESTIONS = [
  'Como está o dia de hoje?',
  'Como foram minhas vendas nesta semana?',
  'Quais produtos mais vendem?',
  'Qual é o meu horário de mais movimento?',
  'O que posso melhorar no meu cardápio?',
  'Para qual produto vale fazer uma promoção?',
];

const SUGGESTIONS_BY_SCREEN: Array<{ prefix: string; suggestions: string[] }> = [
  {
    prefix: '/dashboard/catalog',
    suggestions: [
      'O que posso melhorar no meu cardápio?',
      'Quais produtos vendem menos?',
      'Quantos produtos estão sem foto ou descrição?',
      'Para qual produto vale fazer uma promoção?',
    ],
  },
  {
    prefix: '/dashboard/orders',
    suggestions: [
      'Como está o dia de hoje?',
      'Qual é o meu horário de mais movimento?',
      'Quantos pedidos foram cancelados nesta semana?',
      'Quais produtos mais vendem?',
    ],
  },
  {
    prefix: '/dashboard/reports',
    suggestions: [
      'Como foram minhas vendas nesta semana?',
      'Meu ticket médio subiu ou caiu?',
      'Qual é o meu horário de mais movimento?',
      'Como foi este mês comparado ao anterior?',
    ],
  },
  {
    prefix: '/dashboard/offers',
    suggestions: [
      'Para qual produto vale fazer uma promoção?',
      'Quais produtos vendem menos?',
      'Quais produtos mais vendem?',
    ],
  },
];

/** Sugestões de pergunta de acordo com a tela em que o lojista está. */
export function suggestionsForPath(path: string): string[] {
  return (
    SUGGESTIONS_BY_SCREEN.find((item) => path.startsWith(item.prefix))?.suggestions ??
    DEFAULT_SUGGESTIONS
  );
}

export interface SummaryHighlight {
  label: string;
  text: string;
}

/**
 * As três linhas do resumo do dia ("- **Movimento:** ..."). Se a IA fugir do
 * formato, devolve `null` e a tela mostra o texto normal.
 */
export function parseSummaryHighlights(text: string): SummaryHighlight[] | null {
  const highlights: SummaryHighlight[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const match = /^[-•*]?\s*\*\*([^*:]{2,24}):?\*\*:?\s*(.+)$/.exec(line);
    if (!match) return null;
    highlights.push({ label: match[1]!.trim(), text: match[2]!.replace(/\*\*/g, '').trim() });
  }
  return highlights.length >= 2 && highlights.length <= 4 ? highlights : null;
}
