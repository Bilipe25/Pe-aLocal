'use client';

import type { ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';

import { readPrintFit, type PaperWidth, type PrintFit } from './paper';

/** Área que as impressoras de cupom conseguem imprimir em cada bobina. */
const PRINTABLE_MM: Record<PaperWidth, number> = { '80': 72, '58': 48 };
/** Quanto cada passo de margem tira da largura, somando os dois lados. */
const MARGIN_STEP_MM = 4;
const LARGE_TEXT_SCALE = 1.2;
const MM_PER_PX = 25.4 / 96;
/** Borda e respiro do destaque, e largura média de uma maiúscula em negrito. */
const BANNER_FRAME_PX = 12;
const BANNER_LETTER_EM = 0.78;
/** Espaço em branco no fim, para o corte não pegar a última linha. */
const FEED_MM = 4;
/** O navegador pode não avisar que terminou: a fila segue mesmo assim. */
const PRINT_END_TIMEOUT_MS = 20_000;

const BLANK_DOCUMENT =
  '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"></head><body></body></html>';

function sheetStyles(paper: PaperWidth, fit: PrintFit) {
  const width = PRINTABLE_MM[paper] - fit.margin * MARGIN_STEP_MM;
  const px = (size: number) => `${Math.round(size * (fit.largeText ? LARGE_TEXT_SCALE : 1))}px`;
  // O destaque não pode quebrar no meio da palavra: “CANCELA-DO” confunde a cozinha.
  const banner = (size: number, longestWord: number) => {
    const fits = (width / MM_PER_PX - BANNER_FRAME_PX) / (longestWord * BANNER_LETTER_EM);
    return `${Math.floor(Math.min(size * (fit.largeText ? LARGE_TEXT_SCALE : 1), fits))}px`;
  };
  return `
    html, body { margin: 0; background: #fff; }
    #sheet { box-sizing: border-box; width: ${width}mm; margin: 0 auto; padding-top: 2mm;
      display: flow-root; color: #000; font: ${px(12)}/1.35 ui-monospace, 'Courier New', monospace; overflow-wrap: anywhere; }
    hr { border: 0; border-top: 1px dashed #000; margin: 6px 0; }
    p { margin: 0; }
    .pos-print-row { display: flex; justify-content: space-between; gap: 8px; }
    .pos-print-row span:last-child { flex: none; max-width: 60%; text-align: right; }
    .pos-print-center { text-align: center; }
    .pos-print-strong { font-weight: 700; }
    .pos-print-big { font-size: ${px(26)}; font-weight: 800; }
    .pos-print-ticket { font-size: ${px(14)}; }
    .pos-print-item { font-size: ${px(15)}; }
    .pos-print-line { margin: 4px 0; }
    .pos-print-detail { padding-left: 10px; }
    .ticket { font: ${px(15)}/1.3 Arial, Helvetica, sans-serif; }
    .ticket-number { font-size: ${px(34)}; font-weight: 800; line-height: 1.1; text-align: center; }
    .ticket-banner { margin: 4px 0; border: 2px solid #000; padding: 3px; font-size: ${banner(18, 'IDENTIFICADO'.length)}; font-weight: 800; text-align: center; }
    .ticket-cancelled { background: #000; color: #fff; font-size: ${banner(30, 'CANCELADO'.length)}; print-color-adjust: exact; }
    .ticket-center { text-align: center; }
    .ticket-strong { font-weight: 700; }
    .ticket-large { font-size: ${px(19)}; font-weight: 700; }
    .ticket-item { margin: 8px 0; break-inside: avoid; }
    .ticket-option { padding-left: 14px; font-size: ${px(16)}; font-weight: 700; }
    .ticket-note { margin: 3px 0 0 14px; border-left: 3px solid #000; padding-left: 6px; font-weight: 700; }
    .ticket-text { white-space: pre-line; }
  `;
}

/** `size` exige altura: “80mm auto” é inválido e o navegador ignora a regra inteira. */
export function thermalPageRule(paper: PaperWidth, contentHeightPx: number) {
  const width = Number(paper);
  // Página mais larga que alta sairia deitada em algumas impressoras.
  const height = Math.max(width + 1, Math.ceil(contentHeightPx * MM_PER_PX) + FEED_MM);
  return `@page { size: ${width}mm ${height}mm; margin: 0; }`;
}

function loadFrame(paper: PaperWidth) {
  return new Promise<HTMLIFrameElement>((resolve) => {
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.tabIndex = -1;
    // Fora da tela, mas com tamanho: `display: none` imprimiria em branco.
    frame.style.cssText = `position:fixed;left:-10000px;top:0;width:${paper}mm;height:100mm;border:0;`;
    frame.addEventListener('load', () => resolve(frame), { once: true });
    // Sem endereço: a política de segurança do painel bloqueia iframes por URL.
    frame.srcdoc = BLANK_DOCUMENT;
    document.body.appendChild(frame);
  });
}

async function printSheet(sheet: ReactNode, paper: PaperWidth, title: string) {
  const frame = await loadFrame(paper);
  const frameWindow = frame.contentWindow;
  const frameDocument = frame.contentDocument;
  if (!frameWindow || !frameDocument) {
    frame.remove();
    throw new Error('Não foi possível preparar a impressão.');
  }
  frameDocument.title = title;
  const styles = frameDocument.createElement('style');
  styles.textContent = sheetStyles(paper, readPrintFit());
  frameDocument.head.appendChild(styles);
  const container = frameDocument.createElement('div');
  container.id = 'sheet';
  frameDocument.body.appendChild(container);
  const root = createRoot(container);
  try {
    flushSync(() => root.render(sheet));
    const page = frameDocument.createElement('style');
    page.textContent = thermalPageRule(paper, container.getBoundingClientRect().height);
    frameDocument.head.appendChild(page);

    let timeout: number | undefined;
    const finished = new Promise<boolean>((resolve) => {
      frameWindow.addEventListener('afterprint', () => resolve(true), { once: true });
      timeout = window.setTimeout(() => resolve(false), PRINT_END_TIMEOUT_MS);
    });
    frameWindow.print();
    const confirmed = await finished;
    window.clearTimeout(timeout);
    return confirmed;
  } finally {
    root.unmount();
    frame.remove();
  }
}

let queue: Promise<unknown> = Promise.resolve();

/**
 * Imprime cada folha como um trabalho separado, uma por vez e na ordem do pedido:
 * assim a impressora corta o papel entre as vias. Terminar aqui significa que a folha
 * foi entregue ao navegador, não que saiu no papel. Devolve `false` se o navegador não
 * confirmou alguma delas.
 */
export function printThermal(
  sheets: ReactNode[],
  paper: PaperWidth,
  title: string,
): Promise<boolean> {
  const job = queue.then(async () => {
    let confirmed = true;
    for (const sheet of sheets) {
      if (!(await printSheet(sheet, paper, title))) confirmed = false;
    }
    return confirmed;
  });
  queue = job.catch(() => undefined);
  return job;
}
