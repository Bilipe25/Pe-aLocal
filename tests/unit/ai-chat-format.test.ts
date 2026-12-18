import { describe, expect, it } from 'vitest';

import {
  findScreenLinks,
  parseRichText,
  parseSummaryHighlights,
  suggestionsForPath,
  visibleStreamText,
} from '@/domain/ai/chat-format';
import { readSseJson, readStreamDelta } from '@/server/ai/providers/response';

describe('texto do assistente na tela', () => {
  it('separa parágrafos, listas e negrito', () => {
    expect(parseRichText('Vendeu **R$ 120,00** hoje.\n\n- X-Bacon\n- **Batata**')).toEqual([
      {
        type: 'paragraph',
        parts: [
          { text: 'Vendeu ', bold: false },
          { text: 'R$ 120,00', bold: true },
          { text: ' hoje.', bold: false },
        ],
      },
      {
        type: 'list',
        items: [[{ text: 'X-Bacon', bold: false }], [{ text: 'Batata', bold: true }]],
      },
    ]);
  });

  it('não mostra asteriscos soltos enquanto a resposta chega', () => {
    expect(parseRichText('Vendeu **R$ 12')).toEqual([
      { type: 'paragraph', parts: [{ text: 'Vendeu R$ 12', bold: false }] },
    ]);
  });

  it('esconde o raciocínio e a etiqueta de ação durante o streaming', () => {
    expect(visibleStreamText('<think>hmm</think>Vou pausar.\n[[ACAO: PAU')).toBe('Vou pausar.');
    expect(visibleStreamText('Certo.\n[')).toBe('Certo.');
    expect(visibleStreamText('Oi <think>pensando')).toBe('Oi');
  });

  it('transforma telas citadas em atalhos, sem repetir nem a tela atual', () => {
    const text = 'Veja na tela Relatórios. Na tela "Catálogo" e de novo na tela Relatórios.';
    expect(findScreenLinks(text)).toEqual([
      { label: 'Relatórios', href: '/dashboard/reports' },
      { label: 'Catálogo', href: '/dashboard/catalog' },
    ]);
    expect(findScreenLinks(text, '/dashboard/catalog/review')).toEqual([
      { label: 'Relatórios', href: '/dashboard/reports' },
    ]);
    expect(findScreenLinks('Sem tela nenhuma aqui.')).toEqual([]);
    expect(findScreenLinks('Confira na tela **Relatórios**.')).toEqual([
      { label: 'Relatórios', href: '/dashboard/reports' },
    ]);
  });

  it('sugere perguntas de acordo com a tela', () => {
    expect(suggestionsForPath('/dashboard/catalog')).toContain(
      'Quantos produtos estão sem foto ou descrição?',
    );
    expect(suggestionsForPath('/dashboard')).toContain('Como está o dia de hoje?');
  });

  it('lê os três destaques do resumo do dia', () => {
    expect(
      parseSummaryHighlights(
        '- **Movimento:** 3 pedidos, acima de ontem.\n- **Destaque:** X-Bacon.\n- **Para hoje:** divulgue o combo.',
      ),
    ).toEqual([
      { label: 'Movimento', text: '3 pedidos, acima de ontem.' },
      { label: 'Destaque', text: 'X-Bacon.' },
      { label: 'Para hoje', text: 'divulgue o combo.' },
    ]);
    expect(parseSummaryHighlights('Hoje foi um dia calmo, com 2 pedidos.')).toBeNull();
  });
});

function sse(chunks: string[]) {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
}

describe('streaming dos provedores', () => {
  it('lê eventos SSE mesmo quebrados no meio e para no [DONE]', async () => {
    const events: unknown[] = [];
    for await (const event of readSseJson(
      sse([
        'data: {"response":"Ol',
        'á"}\n\ndata: {"choices":[{"delta":{"content":"!"}}]}\n',
        'data: [DONE]\n',
        'data: {"response":"x"}\n',
      ]),
      1000,
    )) {
      events.push(event);
    }
    expect(events.map(readStreamDelta)).toEqual(['Olá', '!']);
  });

  it('ignora eventos sem texto', () => {
    expect(readStreamDelta({ usage: { prompt_tokens: 1 } })).toBe('');
    expect(readStreamDelta(null)).toBe('');
  });
});
