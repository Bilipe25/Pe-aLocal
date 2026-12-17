export const CATALOG_IMPORT_MAX_ROWS = 500;

export interface CatalogImportRow {
  line: number;
  category: string;
  name: string;
  description: string;
  priceCents: number;
}

export interface CatalogImportParseResult {
  rows: CatalogImportRow[];
  errors: { line: number; message: string }[];
}

export const CATALOG_IMPORT_TEMPLATE =
  'Categoria;Produto;Descrição;Preço\n' +
  'Hambúrgueres;X-Burguer;Pão, carne 150g, queijo e molho da casa;24,90\n' +
  'Bebidas;Refrigerante lata;350 ml;6,00\n';

function detectSeparator(firstLine: string): string {
  if (firstLine.includes('\t')) return '\t';
  if (firstLine.includes(';')) return ';';
  return ',';
}

/** Divide uma linha respeitando aspas ("a;b" fica numa célula só). */
function splitLine(line: string, separator: string): string[] {
  const cells: string[] = [];
  let current = '';
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index]!;
    if (char === '"') {
      if (quoted && line[index + 1] === '"') {
        current += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (char === separator && !quoted) {
      cells.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  cells.push(current);
  return cells.map((cell) => cell.trim());
}

/** Aceita "29,90", "R$ 29,90", "29.90" e "1.234,56". Devolve centavos ou null. */
export function parsePriceToCents(value: string): number | null {
  let text = value.replace(/R\$/gi, '').replace(/\s/g, '');
  if (!text) return null;
  if (text.includes(',')) {
    text = text.replace(/\./g, '').replace(',', '.');
  } else if (/^\d{1,3}(\.\d{3})+$/.test(text)) {
    text = text.replace(/\./g, '');
  }
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return null;
  const cents = Math.round(Number(text) * 100);
  return Number.isFinite(cents) && cents <= 99_999_999 ? cents : null;
}

function normalizeHeader(value: string) {
  return value.toLocaleLowerCase('pt-BR').normalize('NFD').replace(/[̀-ͯ]/g, '');
}

/**
 * Lê a planilha do lojista (CSV com ; ou , ou colada do Excel/Sheets, com tab).
 * Colunas: Categoria, Produto, Descrição (opcional), Preço.
 */
export function parseCatalogImport(text: string): CatalogImportParseResult {
  const lines = text
    .replace(/^﻿/, '')
    .split(/\r?\n/)
    .map((line, index) => ({ line: index + 1, text: line }))
    .filter((entry) => entry.text.trim() !== '');
  const rows: CatalogImportRow[] = [];
  const errors: { line: number; message: string }[] = [];
  if (lines.length === 0) return { rows, errors };

  const separator = detectSeparator(lines[0]!.text);
  let columns = { category: 0, name: 1, description: 2, price: 3 };
  const header = splitLine(lines[0]!.text, separator).map(normalizeHeader);
  const hasHeader = header.some((cell) => cell === 'categoria' || cell === 'produto');
  if (hasHeader) {
    const find = (...names: string[]) => header.findIndex((cell) => names.includes(cell));
    columns = {
      category: find('categoria'),
      name: find('produto', 'nome'),
      description: find('descricao', 'ingredientes'),
      price: find('preco', 'valor'),
    };
    if (columns.category < 0 || columns.name < 0 || columns.price < 0) {
      errors.push({
        line: 1,
        message: 'O cabeçalho precisa ter as colunas Categoria, Produto e Preço.',
      });
      return { rows, errors };
    }
  } else if (header.length === 3) {
    // Sem descrição: Categoria, Produto, Preço.
    columns = { category: 0, name: 1, description: -1, price: 2 };
  }

  for (const entry of hasHeader ? lines.slice(1) : lines) {
    if (rows.length >= CATALOG_IMPORT_MAX_ROWS) {
      errors.push({
        line: entry.line,
        message: `A planilha passou de ${CATALOG_IMPORT_MAX_ROWS} produtos; o restante foi ignorado.`,
      });
      break;
    }
    const cells = splitLine(entry.text, separator);
    const category = cells[columns.category] ?? '';
    const name = cells[columns.name] ?? '';
    const description = columns.description >= 0 ? (cells[columns.description] ?? '') : '';
    const priceText = cells[columns.price] ?? '';
    const priceCents = parsePriceToCents(priceText);

    if (category.length < 2 || category.length > 80) {
      errors.push({ line: entry.line, message: 'Categoria deve ter entre 2 e 80 letras.' });
    } else if (name.length < 2 || name.length > 120) {
      errors.push({ line: entry.line, message: 'Produto deve ter entre 2 e 120 letras.' });
    } else if (description.length > 500) {
      errors.push({ line: entry.line, message: 'Descrição passou de 500 letras.' });
    } else if (priceCents === null) {
      errors.push({ line: entry.line, message: `Preço inválido: "${priceText}".` });
    } else {
      rows.push({ line: entry.line, category, name, description, priceCents });
    }
  }
  return { rows, errors };
}
