import type {
  PublicStorefrontCategoryDto,
  PublicStorefrontProductSummaryDto,
} from '@/types/storefront';

export type CatalogSort = 'RELEVANCE' | 'PRICE_ASC' | 'PRICE_DESC';

export interface CatalogFilterState {
  query: string;
  sort: CatalogSort;
  onlyAvailable: boolean;
}

/**
 * Minúsculas, sem acento e sem pontuação: "X-Búrguer" vira "x burguer".
 * Hífen, barra e ponto separam palavras, como o cliente as digita.
 */
export function normalizeSearchText(value: string) {
  return value
    .toLocaleLowerCase('pt-BR')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Palavras que o cliente usa e que o cardápio costuma escrever de outro jeito.
 * Cada termo digitado também procura as alternativas da sua lista.
 */
const SEARCH_SYNONYMS: Record<string, readonly string[]> = {
  refri: ['refrigerante', 'coca', 'guarana', 'fanta', 'sprite', 'pepsi', 'soda'],
  refrigerante: ['refri', 'coca', 'guarana', 'fanta', 'sprite', 'pepsi', 'soda'],
  hamburguer: ['burguer', 'burger', 'hamburger', 'lanche'],
  hamburger: ['hamburguer', 'burguer', 'burger', 'lanche'],
  burger: ['burguer', 'hamburguer', 'hamburger'],
  burguer: ['burger', 'hamburguer', 'hamburger'],
  lanche: ['hamburguer', 'burguer', 'burger', 'sanduiche'],
  sanduiche: ['lanche', 'sanduba'],
  porcao: ['porcoes', 'petisco'],
  petisco: ['porcao', 'porcoes'],
  sobremesa: ['doce', 'sorvete', 'pudim'],
  doce: ['sobremesa'],
  agua: ['mineral'],
  cerveja: ['chopp', 'chope', 'long neck'],
  chopp: ['chope', 'cerveja'],
  pizza: ['pizzas'],
};

interface SearchDocument {
  /** Palavras do texto, já normalizadas. */
  tokens: readonly string[];
  /** Texto sem espaços: "xburguerclassico" acha "xburguer" e "x burguer". */
  compact: string;
}

function createSearchDocument(text: string): SearchDocument {
  const normalized = normalizeSearchText(text);
  return {
    tokens: normalized ? normalized.split(' ') : [],
    compact: normalized.replaceAll(' ', ''),
  };
}

/** Distância de edição limitada: devolve `max + 1` assim que passa do limite. */
function boundedEditDistance(left: string, right: string, max: number) {
  if (Math.abs(left.length - right.length) > max) return max + 1;
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let i = 1; i <= left.length; i += 1) {
    const current = [i];
    let rowMinimum = i;
    for (let j = 1; j <= right.length; j += 1) {
      const cost = left[i - 1] === right[j - 1] ? 0 : 1;
      const value = Math.min(previous[j]! + 1, current[j - 1]! + 1, previous[j - 1]! + cost);
      current.push(value);
      rowMinimum = Math.min(rowMinimum, value);
    }
    if (rowMinimum > max) return max + 1;
    previous = current;
  }
  return previous[right.length]!;
}

function singular(term: string) {
  return term.length > 3 && term.endsWith('s') ? term.slice(0, -1) : term;
}

function termMatchesExactly(term: string, document: SearchDocument) {
  const base = singular(term);
  return document.tokens.some((token) => token.includes(term) || token.includes(base));
}

/** Tolera uma letra trocada, faltando ou sobrando em palavras de 5 letras ou mais. */
function termMatchesWithTypo(term: string, document: SearchDocument) {
  if (term.length < 5) return false;
  const allowed = term.length >= 9 ? 2 : 1;
  return document.tokens.some((token) => {
    if (token.length < 4) return false;
    if (boundedEditDistance(term, token, allowed) <= allowed) return true;
    // Palavra ainda sendo digitada: compara com o começo da palavra do cardápio.
    return (
      token.length > term.length &&
      boundedEditDistance(term, token.slice(0, term.length), allowed) <= allowed
    );
  });
}

export type SearchPrecision = 'strict' | 'loose';

function termMatches(term: string, document: SearchDocument, precision: SearchPrecision) {
  if (termMatchesExactly(term, document)) return true;
  if (precision === 'strict') return false;
  const synonyms = SEARCH_SYNONYMS[singular(term)] ?? SEARCH_SYNONYMS[term] ?? [];
  if (synonyms.some((synonym) => termMatchesExactly(normalizeSearchText(synonym), document))) {
    return true;
  }
  return termMatchesWithTypo(term, document);
}

export interface SearchQuery {
  terms: readonly string[];
  compact: string;
}

export function parseSearchQuery(value: string): SearchQuery {
  const normalized = normalizeSearchText(value);
  return {
    terms: normalized ? normalized.split(' ') : [],
    compact: normalized.replaceAll(' ', ''),
  };
}

/**
 * Cada palavra digitada precisa aparecer, em qualquer ordem: "frita batata"
 * acha "Batata Frita". A consulta inteira sem espaços também vale:
 * "x burguer" acha "X-Burguer".
 */
export function matchesSearchQuery(
  query: SearchQuery,
  document: SearchDocument,
  precision: SearchPrecision = 'loose',
) {
  if (query.terms.length === 0) return true;
  if (query.compact.length >= 3 && document.compact.includes(query.compact)) return true;
  return query.terms.every((term) => termMatches(term, document, precision));
}

function compareText(
  left: PublicStorefrontProductSummaryDto,
  right: PublicStorefrontProductSummaryDto,
) {
  return (
    left.name.localeCompare(right.name, 'pt-BR', { sensitivity: 'base' }) ||
    left.id.localeCompare(right.id)
  );
}

export function sortCatalogProducts(
  products: readonly PublicStorefrontProductSummaryDto[],
  sort: CatalogSort,
  promotionalPrices: ReadonlyMap<string, number> = new Map(),
): PublicStorefrontProductSummaryDto[] {
  const order = new Map(products.map((product, index) => [product.id, index]));

  return [...products].sort((left, right) => {
    const availabilityDifference = Number(left.isSoldOut) - Number(right.isSoldOut);
    if (availabilityDifference !== 0) return availabilityDifference;

    if (sort === 'PRICE_ASC' || sort === 'PRICE_DESC') {
      const priceDifference =
        (promotionalPrices.get(left.id) ?? left.basePrice) -
        (promotionalPrices.get(right.id) ?? right.basePrice);
      if (priceDifference !== 0) {
        return sort === 'PRICE_ASC' ? priceDifference : -priceDifference;
      }
      return compareText(left, right);
    }

    const featuredDifference = Number(right.isFeatured) - Number(left.isFeatured);
    if (featuredDifference !== 0) return featuredDifference;

    const storeOrderDifference = (order.get(left.id) ?? 0) - (order.get(right.id) ?? 0);
    if (storeOrderDifference !== 0) return storeOrderDifference;

    return compareText(left, right);
  });
}

function nameScore(query: SearchQuery, document: SearchDocument | undefined) {
  if (!document) return 0;
  if (query.compact.length >= 2 && document.compact.includes(query.compact)) return 2;
  return query.terms.every((term) => termMatchesExactly(term, document)) ? 1 : 0;
}

function rankByName(
  products: readonly PublicStorefrontProductSummaryDto[],
  nameDocument: (product: PublicStorefrontProductSummaryDto) => SearchDocument | undefined,
  query: SearchQuery,
) {
  return products
    .map((product, position) => ({
      product,
      position,
      score: nameScore(query, nameDocument(product)),
    }))
    .sort(
      (left, right) =>
        Number(left.product.isSoldOut) - Number(right.product.isSoldOut) ||
        right.score - left.score ||
        left.position - right.position,
    )
    .map((entry) => entry.product);
}

export interface CatalogIndex {
  filter(filters: CatalogFilterState): PublicStorefrontCategoryDto[];
}

export function createCatalogIndex(
  categories: readonly PublicStorefrontCategoryDto[],
  promotionalPrices: ReadonlyMap<string, number> = new Map(),
): CatalogIndex {
  const indexedCategories = categories.map((category) => {
    const productDocuments = new Map(
      category.products.map(
        (product) =>
          [product, createSearchDocument(`${product.name} ${product.description ?? ''}`)] as const,
      ),
    );
    const nameDocuments = new Map(
      category.products.map((product) => [product, createSearchDocument(product.name)] as const),
    );
    const sortedProducts = new Map<CatalogSort, readonly PublicStorefrontProductSummaryDto[]>();

    return {
      source: category,
      categoryDocument: createSearchDocument(category.name),
      productDocuments,
      nameDocuments,
      sortedProducts,
    };
  });

  return {
    filter(filters) {
      const query = parseSearchQuery(filters.query);
      const hasQuery = query.terms.length > 0;

      const run = (precision: SearchPrecision) =>
        indexedCategories.flatMap((category) => {
          let orderedProducts = category.sortedProducts.get(filters.sort);
          if (!orderedProducts) {
            orderedProducts = sortCatalogProducts(
              category.source.products,
              filters.sort,
              promotionalPrices,
            );
            category.sortedProducts.set(filters.sort, orderedProducts);
          }

          const categoryMatches =
            hasQuery && matchesSearchQuery(query, category.categoryDocument, precision);
          const products = orderedProducts.filter((product) => {
            if (filters.onlyAvailable && product.isSoldOut) return false;
            if (!hasQuery || categoryMatches) return true;
            const document = category.productDocuments.get(product);
            return document ? matchesSearchQuery(query, document, precision) : false;
          });

          // Na relevância, quem tem o termo no nome vem antes de quem só o cita
          // na descrição: "x burguer" mostra o X-Burguer primeiro.
          const ranked =
            hasQuery && filters.sort === 'RELEVANCE'
              ? rankByName(products, (product) => category.nameDocuments.get(product), query)
              : products;

          return ranked.length > 0
            ? [
                {
                  ...category.source,
                  products: ranked,
                },
              ]
            : [];
        });

      // Primeiro o que bate como foi digitado; sinônimos e erros de digitação
      // só entram quando nada bate exatamente, para não poluir o resultado.
      const strict = run('strict');
      return strict.length > 0 || !hasQuery ? strict : run('loose');
    },
  };
}

export function filterIndexedCatalog(
  index: CatalogIndex,
  filters: CatalogFilterState,
): PublicStorefrontCategoryDto[] {
  return index.filter(filters);
}

export function filterCatalog(
  categories: readonly PublicStorefrontCategoryDto[],
  filters: CatalogFilterState,
): PublicStorefrontCategoryDto[] {
  return createCatalogIndex(categories).filter(filters);
}
