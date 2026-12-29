import { parseSummaryHighlights } from '@/domain/ai/chat-format';
import { brl, type StoreFactsInput } from '@/domain/ai/store-insights';

/**
 * O resumo do dia tem duas partes: os números, escritos aqui, e os comentários da IA. A IA
 * não escreve valores nem explica causas; se escrever, a frase dela é trocada por outra do
 * próprio sistema.
 */
export interface DailySummaryBase {
  movement: string;
  highlight: string;
  suggestion: string;
  /** Nomes e horários da ficha: podem ter dígitos ("Coca 2 L", "19h–20h"). */
  labels: string[];
}

const percent = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });

function plural(count: number, one: string, many: string) {
  return `${count} ${count === 1 ? one : many}`;
}

function movementText({ today: { period, summary } }: StoreFactsInput) {
  const { direction, changePercent } = summary.comparisons.sales;
  const base = period.comparisonLabel.charAt(0).toLowerCase() + period.comparisonLabel.slice(1);
  const change =
    direction === 'NO_BASE' || changePercent === null
      ? 'Ainda não há período anterior para comparar'
      : direction === 'STABLE'
        ? `Vendas estáveis em relação a ${base}`
        : `Vendas ${percent.format(Math.abs(changePercent))}% ${changePercent > 0 ? 'acima' : 'abaixo'} de ${base}`;
  return `${period.label}: ${plural(summary.orderCount, 'pedido', 'pedidos')} e ${brl(summary.salesCents)} em vendas. ${change}.`;
}

function highlightText({ advanced, today, last7 }: StoreFactsInput) {
  const top = advanced ? today.products.top[0] : undefined;
  if (top)
    return `${top.name} é o mais vendido de hoje, com ${plural(top.quantity, 'unidade', 'unidades')}.`;
  const { orderCount, salesCents } = last7.summary;
  return `Nos últimos 7 dias: ${plural(orderCount, 'pedido', 'pedidos')} e ${brl(salesCents)} em vendas.`;
}

function suggestionText({ today, catalog }: StoreFactsInput) {
  if (today.summary.pendingCents > 0) {
    return `Confira os pagamentos na tela Pedidos: falta receber ${brl(today.summary.pendingCents)} de hoje.`;
  }
  if (catalog.unavailable > 0) {
    return `Confira no Catálogo ${plural(catalog.unavailable, 'produto indisponível', 'produtos indisponíveis')}.`;
  }
  if (catalog.withoutImage > 0) {
    return `Coloque foto em ${plural(catalog.withoutImage, 'produto', 'produtos')} do Catálogo.`;
  }
  return 'Acompanhe os pedidos de hoje na tela Pedidos.';
}

export function dailySummaryBase(input: StoreFactsInput): DailySummaryBase {
  const { today, last30 } = input;
  const labels = [
    ...today.products.top.map((product) => product.name),
    ...last30.products.top.map((product) => product.name),
    ...last30.products.movements.map((product) => product.name),
    last30.hours.peak?.label,
    last30.hours.quiet?.label,
  ].filter((label): label is string => Boolean(label));
  return {
    movement: movementText(input),
    highlight: highlightText(input),
    suggestion: suggestionText(input),
    // Os mais longos primeiro: "Coca 2 L Zero" antes de "Coca 2 L".
    labels: [...new Set(labels)].sort((a, b) => b.length - a.length),
  };
}

const NUMBER_WORDS =
  /\d|%|r\$|por cento|\b(?:dobr|triplic|metade|dezena|centena|milhar|(?:duas|dois|tr[êe]s|quatro|cinco|seis|sete|oito|nove|dez|onze|doze|treze|quinze|vinte|trinta|quarenta|cinquenta|cem|cento|mil)(?![\p{L}]))/iu;
const CAUSE_WORDS =
  /\b(?:porque|pois|por causa|por conta|devido|gra[çc]as a|em raz[ãa]o|motivo|culpa|causad|provocad|por isso)/i;

/** Frase da IA sem valor escrito por ela e sem causa inventada. */
export function isSafeSummaryText(text: string, labels: readonly string[]) {
  let rest = text.toLocaleLowerCase('pt-BR');
  for (const label of labels) rest = rest.replaceAll(label.toLocaleLowerCase('pt-BR'), ' ');
  return !NUMBER_WORDS.test(rest) && !CAUSE_WORDS.test(rest);
}

/** Monta as três linhas: Movimento é sempre do sistema; as outras, da IA quando seguras. */
export function composeDailySummary(aiText: string, base: DailySummaryBase) {
  const lines = parseSummaryHighlights(aiText) ?? [];
  const pick = (label: string, fallback: string) => {
    const text = lines.find((line) => line.label.toLowerCase() === label.toLowerCase())?.text;
    return text && isSafeSummaryText(text, base.labels) ? text : fallback;
  };
  return [
    `- **Movimento:** ${base.movement}`,
    `- **Destaque:** ${pick('Destaque', base.highlight)}`,
    `- **Para hoje:** ${pick('Para hoje', base.suggestion)}`,
  ].join('\n');
}
