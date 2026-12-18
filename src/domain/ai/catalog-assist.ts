import { z } from 'zod';

import { cleanWritingOutput } from '@/domain/ai/writing';
import {
  CATALOG_IMPORT_MAX_ROWS,
  parseCatalogImport,
  parsePriceToCents,
  type CatalogImportRow,
} from '@/domain/catalog/csv-import';

// =============================================================================
// Fase 3 do assistente: importar cardápio de texto e revisar o cardápio
// =============================================================================

// -----------------------------------------------------------------------------
// Importar de texto colado
// -----------------------------------------------------------------------------

/** ~1.700 tokens de entrada: cabe um cardápio de WhatsApp ou PDF de 1-2 páginas. */
export const AI_MENU_IMPORT_MAX_CHARS = 6000;

export const menuImportInputSchema = z.object({
  text: z
    .string()
    .trim()
    .min(20, 'Cole o texto do cardápio, com os produtos e os preços.')
    .max(
      AI_MENU_IMPORT_MAX_CHARS,
      `Cole no máximo ${AI_MENU_IMPORT_MAX_CHARS} caracteres por vez.`,
    ),
});

const IMPORT_HEADER = 'Categoria;Produto;Descrição;Preço';

export function buildMenuImportPrompt(text: string) {
  return {
    system: [
      'Você converte cardápios de restaurante em uma planilha. Responda SOMENTE com as linhas da planilha, sem comentários.',
      `Primeira linha exatamente: ${IMPORT_HEADER}`,
      'Uma linha por produto, colunas separadas por ponto e vírgula. Não use ponto e vírgula dentro das colunas.',
      'Copie nomes, descrições e preços exatamente como estão no texto. Não invente nada e não corrija preços.',
      'Descrição: só o que o texto traz sobre o produto (ingredientes, tamanho, ml). Se não houver, deixe vazio.',
      'Preço no formato 24,90, sem R$. Ignore itens sem preço.',
      'Se o produto tem vários tamanhos com preços diferentes, faça uma linha por tamanho, com o tamanho entre parênteses no nome: Pizza Calabresa (Grande).',
      'Categoria: o título da seção do texto, sem emojis e sem a lista de tamanhos (ex.: "PIZZAS (P/M/G)" vira "Pizzas"). Sem título, use "Cardápio".',
      'Ignore adicionais com "+" (ex.: bacon extra + 3,00), taxas, telefone, endereço, horário e formas de pagamento.',
    ].join('\n'),
    user: `Texto do cardápio:\n"""\n${text}\n"""`,
    maxTokens: 3000,
    temperature: 0,
    // Cardápio grande gera muitas linhas: espera mais que um texto curto.
    timeoutMs: 90_000,
  };
}

/** Todos os valores que aparecem no texto, em centavos (para conferir os preços). */
export function pricesInText(text: string): Set<number> {
  const found = new Set<number>();
  for (const match of text.matchAll(
    /\d{1,3}(?:[.\s]\d{3})*(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?/g,
  )) {
    const cents = parsePriceToCents(match[0].replace(/\s/g, ''));
    if (cents !== null) found.add(cents);
  }
  return found;
}

export interface MenuImportRow extends Omit<CatalogImportRow, 'line'> {
  /** O preço aparece no texto colado? Se não, a IA pode ter errado. */
  priceInText: boolean;
}

/** Lê a planilha que a IA devolveu e marca preços que não estão no texto original. */
export function parseMenuImportOutput(raw: string, sourceText: string) {
  const lines = raw
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/```[a-z]*\n?/gi, '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.includes(';'));
  const headerIndex = lines.findIndex((line) => /^categoria\s*;/i.test(line));
  const body = headerIndex >= 0 ? lines.slice(headerIndex + 1) : lines;
  const parsed = parseCatalogImport([IMPORT_HEADER, ...body].join('\n'));
  const normalize = (text: string) =>
    text
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();
  const linesByProduct = sourceText.split(/\r?\n/).map(normalize);
  const seen = new Set<string>();
  const rows: MenuImportRow[] = [];
  for (const row of parsed.rows) {
    const key = `${row.category}|${row.name}`.toLocaleLowerCase('pt-BR');
    if (seen.has(key)) continue;
    seen.add(key);
    rows.push({
      category: row.category,
      name: row.name,
      description: row.description,
      priceCents: row.priceCents,
      priceInText: linesByProduct.some((line) => {
        const name = normalize(row.name);
        if (!line.startsWith(name)) return false;
        const price = line
          .slice(name.length)
          .match(/^[\s.·:–—-]*(?:r\$\s*)?(\d+(?:[.,]\d{1,2})?)\s*$/i);
        return !!price && parsePriceToCents(price[1]) === row.priceCents;
      }),
    });
    if (rows.length >= CATALOG_IMPORT_MAX_ROWS) break;
  }
  return { rows, skippedLines: parsed.errors.length };
}

// -----------------------------------------------------------------------------
// Descrições em lote
// -----------------------------------------------------------------------------

export const AI_BATCH_DESCRIPTION_MAX = 8;
const BATCH_DESCRIPTION_MAX_CHARS = 180;

export interface BatchDescriptionItem {
  name: string;
  category: string;
}

export function buildBatchDescriptionPrompt(items: BatchDescriptionItem[]) {
  return {
    system: [
      'Você escreve descrições curtas de produtos para o cardápio de um delivery, em português do Brasil.',
      'Uma frase por produto, até 160 caracteres, apetitosa e sem exageros.',
      'Use só o que o nome e a categoria deixam claro (ex.: X-Bacon leva bacon). Não invente ingredientes, tamanho, preço, promoção nem prêmios.',
      'Responda só com as linhas no formato número|descrição, na mesma ordem, sem comentários.',
    ].join('\n'),
    user: items
      .map((item, index) => `${index + 1}|${item.name} (categoria: ${item.category})`)
      .join('\n'),
    maxTokens: items.length * 70 + 40,
    temperature: 0.5,
  };
}

/** Lê "1|texto" por linha. Linhas fora do formato são ignoradas. */
export function parseBatchDescriptions(raw: string, count: number): Map<number, string> {
  const result = new Map<number, string>();
  const text = raw.replace(/<think>[\s\S]*?<\/think>/gi, '');
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*(\d{1,2})\s*[|.):-]\s*(.+)$/.exec(line);
    if (!match) continue;
    const index = Number(match[1]) - 1;
    if (index < 0 || index >= count || result.has(index)) continue;
    const description = cleanWritingOutput(match[2]!, BATCH_DESCRIPTION_MAX_CHARS);
    if (description.length >= 10) result.set(index, description);
  }
  return result;
}

// -----------------------------------------------------------------------------
// Revisão do cardápio (sem IA)
// -----------------------------------------------------------------------------

export interface ReviewProduct {
  id: string;
  name: string;
  description: string | null;
  hasImage: boolean;
  priceCents: number;
  /** Produto tem tamanhos ou sabores com preço próprio (preço base 0 é normal). */
  hasPricedOptions: boolean;
}

export interface ReviewCategory {
  id: string;
  name: string;
  products: ReviewProduct[];
}

export type CatalogReviewIssueId =
  | 'NO_IMAGE'
  | 'NO_DESCRIPTION'
  | 'SHORT_DESCRIPTION'
  | 'ZERO_PRICE'
  | 'DUPLICATE_NAME'
  | 'SHOUTING_NAME'
  | 'LONG_NAME'
  | 'EMPTY_CATEGORY'
  | 'CROWDED_CATEGORY';

export interface CatalogReviewIssue {
  id: CatalogReviewIssueId;
  priority: 1 | 2 | 3;
  title: string;
  tip: string;
  items: Array<{ id: string; name: string; kind: 'product' | 'category' }>;
}

export interface CatalogReview {
  productCount: number;
  /** Produtos com foto e descrição. */
  completePercent: number;
  issues: CatalogReviewIssue[];
}

const CROWDED_CATEGORY = 15;

function isShouting(name: string) {
  const letters = name.replace(/[^\p{L}]/gu, '');
  return letters.length >= 6 && letters === letters.toLocaleUpperCase('pt-BR');
}

/** Checagens rápidas e gratuitas: rodam sempre, sem chamar a IA. */
export function reviewCatalog(categories: ReviewCategory[]): CatalogReview {
  const products = categories.flatMap((category) => category.products);
  const productItem = (product: ReviewProduct) => ({
    id: product.id,
    name: product.name,
    kind: 'product' as const,
  });

  const byName = new Map<string, ReviewProduct[]>();
  for (const product of products) {
    const key = product.name.trim().toLocaleLowerCase('pt-BR');
    byName.set(key, [...(byName.get(key) ?? []), product]);
  }

  const issues: CatalogReviewIssue[] = [
    {
      id: 'NO_IMAGE',
      priority: 1,
      title: 'Produtos sem foto',
      tip: 'Foto é o que mais faz o cliente pedir. Uma foto clara, de cima ou de lado, já ajuda.',
      items: products.filter((product) => !product.hasImage).map(productItem),
    },
    {
      id: 'NO_DESCRIPTION',
      priority: 1,
      title: 'Produtos sem descrição',
      tip: 'Conte o que vem no prato. Dá para pedir à IA um rascunho logo abaixo.',
      items: products.filter((product) => !product.description?.trim()).map(productItem),
    },
    {
      id: 'ZERO_PRICE',
      priority: 1,
      title: 'Produtos com preço zero',
      tip: 'Sem tamanho ou sabor com preço, o produto sai de graça. Confira o preço.',
      items: products
        .filter((product) => product.priceCents === 0 && !product.hasPricedOptions)
        .map(productItem),
    },
    {
      id: 'DUPLICATE_NAME',
      priority: 2,
      title: 'Nomes repetidos',
      tip: 'Dois produtos com o mesmo nome confundem o cliente. Diferencie (ex.: tamanho, sabor).',
      items: [...byName.values()]
        .filter((list) => list.length > 1)
        .flat()
        .map(productItem),
    },
    {
      id: 'SHORT_DESCRIPTION',
      priority: 3,
      title: 'Descrições muito curtas',
      tip: 'Uma frase com os principais ingredientes vende mais que uma palavra só.',
      items: products
        .filter((product) => {
          const length = product.description?.trim().length ?? 0;
          return length > 0 && length < 20;
        })
        .map(productItem),
    },
    {
      id: 'SHOUTING_NAME',
      priority: 3,
      title: 'Nomes em letras maiúsculas',
      tip: 'Nome todo em maiúsculas fica difícil de ler no celular. Prefira "X-Bacon" a "X-BACON".',
      items: products.filter((product) => isShouting(product.name)).map(productItem),
    },
    {
      id: 'LONG_NAME',
      priority: 3,
      title: 'Nomes longos',
      tip: 'Nomes com mais de 40 letras são cortados no celular. Deixe os detalhes na descrição.',
      items: products.filter((product) => product.name.trim().length > 40).map(productItem),
    },
    {
      id: 'EMPTY_CATEGORY',
      priority: 2,
      title: 'Categorias vazias',
      tip: 'Categoria sem produto aparece vazia para o cliente. Adicione produtos ou oculte.',
      items: categories
        .filter((category) => category.products.length === 0)
        .map((category) => ({ id: category.id, name: category.name, kind: 'category' as const })),
    },
    {
      id: 'CROWDED_CATEGORY',
      priority: 3,
      title: 'Categorias muito cheias',
      tip: `Mais de ${CROWDED_CATEGORY} produtos numa categoria cansa quem rola a tela. Divida em grupos menores.`,
      items: categories
        .filter((category) => category.products.length > CROWDED_CATEGORY)
        .map((category) => ({
          id: category.id,
          name: `${category.name} (${category.products.length})`,
          kind: 'category' as const,
        })),
    },
  ];

  const complete = products.filter(
    (product) => product.hasImage && Boolean(product.description?.trim()),
  ).length;
  return {
    productCount: products.length,
    completePercent: products.length ? Math.round((complete / products.length) * 100) : 0,
    issues: issues
      .filter((issue) => issue.items.length > 0)
      .sort((a, b) => a.priority - b.priority || b.items.length - a.items.length),
  };
}

// -----------------------------------------------------------------------------
// Cardápio por foto
// -----------------------------------------------------------------------------

/** Tamanho máximo do arquivo enviado (a foto já chega reduzida pelo navegador). */
export const AI_MENU_PHOTO_MAX_BYTES = 4 * 1024 * 1024;
export const AI_MENU_PDF_MAX_BYTES = 8 * 1024 * 1024;

/**
 * Primeiro passo da foto: só copiar o texto. O lojista confere e corrige antes
 * de a IA organizar em planilha (o mesmo caminho do texto colado).
 */
export function buildMenuPhotoPrompt() {
  return {
    system: [
      'Você lê fotos de cardápios de restaurante e copia o texto delas.',
      'Responda SOMENTE com o texto do cardápio, sem comentários e sem markdown.',
      'Mantenha os títulos das seções em linhas próprias.',
      'Um item por linha: nome, descrição (se houver) e preço, assim: X-Bacon - pão, carne e bacon - 24,90',
      'Copie nomes e preços exatamente como aparecem. Não invente itens nem preços; se não der para ler, pule.',
      'Ignore telefone, endereço, horário, redes sociais e formas de pagamento.',
    ].join('\n'),
    user: 'Copie o cardápio desta foto.',
    maxTokens: 2500,
    temperature: 0,
    timeoutMs: 90_000,
  };
}

/** Limpa o texto lido (foto ou PDF) e corta no limite da caixa de texto. */
export function cleanMenuSourceText(raw: string): { text: string; truncated: boolean } {
  const text = raw
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/```[a-z]*\n?/gi, '')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*/g, '')
    .replace(/^\s*\|?\s*-{3,}.*$/gm, '')
    .replace(/[ \t]*\|[ \t]*/g, ' - ')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^-\s+|\s+-$/gm, '')
    .trim();
  if (text.length <= AI_MENU_IMPORT_MAX_CHARS) return { text, truncated: false };
  const cut = text.slice(0, AI_MENU_IMPORT_MAX_CHARS);
  return { text: cut.slice(0, Math.max(cut.lastIndexOf('\n'), 1)).trim(), truncated: true };
}
