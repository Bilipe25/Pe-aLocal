/** Um adicional pelo nome: o mesmo "Bacon" em vários produtos é uma linha só. */
export interface OptionStockRowDto {
  key: string;
  name: string;
  optionIds: string[];
  products: { id: string; name: string }[];
  groups: string[];
  minPrice: number;
  maxPrice: number;
  /** Quando volta sozinho; nulo se está à venda. */
  until: string | null;
}

export interface OptionStockListDto {
  /** Fuso da loja, para dizer quando volta. */
  timeZone: string;
  out: OptionStockRowDto[];
  available: OptionStockRowDto[];
}

export interface OptionStockSummaryDto {
  names: string[];
  /** Primeira volta prevista. */
  until: string | null;
}

export type PauseOptionsResultDto =
  | { status: 'PAUSED'; name: string; optionIds: string[]; until: string }
  /** Estes produtos ficariam sem opções para um grupo obrigatório. */
  | { status: 'NEEDS_CONFIRMATION'; name: string; products: string[] };
