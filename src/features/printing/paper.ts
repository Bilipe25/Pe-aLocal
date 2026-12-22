export type PaperWidth = '80' | '58';

/** Nome antigo, do PDV: mantém a escolha já feita em cada computador. */
const PAPER_STORAGE_KEY = 'pedidolocal:pos-paper';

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
