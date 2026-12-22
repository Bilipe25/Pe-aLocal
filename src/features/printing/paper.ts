export type PaperWidth = '80' | '58';

/** Nome antigo, do PDV: mantém a escolha já feita em cada computador. */
const PAPER_STORAGE_KEY = 'pedidolocal:pos-paper';

/** Ajuste desta impressora, feito no teste: letra maior e margem extra em cada lado. */
export interface PrintFit {
  largeText: boolean;
  /** 0 a 2; cada passo tira 2 mm de cada lado. */
  margin: number;
}

export const DEFAULT_PRINT_FIT: PrintFit = { largeText: false, margin: 0 };
export const MAX_PRINT_MARGIN = 2;
const FIT_STORAGE_KEY = 'pedidolocal:print-fit';

export function readPrintFit(): PrintFit {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(FIT_STORAGE_KEY) ?? 'null');
    if (!stored || typeof stored !== 'object') return DEFAULT_PRINT_FIT;
    const { largeText, margin } = stored as Partial<PrintFit>;
    return {
      largeText: largeText === true,
      margin: margin === 1 || margin === 2 ? margin : 0,
    };
  } catch {
    return DEFAULT_PRINT_FIT;
  }
}

export function rememberPrintFit(fit: PrintFit) {
  try {
    window.localStorage.setItem(FIT_STORAGE_KEY, JSON.stringify(fit));
  } catch {
    // Sem armazenamento: vale o padrão.
  }
}

export function readPaperWidth(): PaperWidth {
  try {
    return window.localStorage.getItem(PAPER_STORAGE_KEY) === '58' ? '58' : '80';
  } catch {
    return '80';
  }
}

export function rememberPaperWidth(paper: PaperWidth) {
  try {
    window.localStorage.setItem(PAPER_STORAGE_KEY, paper);
  } catch {
    // Sem armazenamento: vale só nesta sessão.
  }
}
