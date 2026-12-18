// @vitest-environment node
import { it, expect, vi } from 'vitest';
import { priceMentionedByOwner } from '@/domain/ai/assistant-actions';
import { parseMenuImportOutput } from '@/domain/ai/catalog-assist';
import { finishPromoText } from '@/domain/ai/promo-text';
import { parseToolCall } from '@/domain/ai/store-tools';
import { readSseJson } from '@/server/ai/providers/response';
import { aiRequestContext, boundedBody } from '@/server/services/ai-request';
import { requireTenantStoreAccess } from '@/server/auth';
import { GOLDEN_CASES, checkGoldenAnswer } from '@/domain/ai/golden-set';
it('compara o produto e o valor da proposta no teste de referência', () => {
  const test = GOLDEN_CASES.find((item) => item.id === 'preco-com-valor')!;
  const check = (item: string, value: string) =>
    checkGoldenAnswer(test, 'Confirma? [[ACAO: PRECO | ' + item + ' | ' + value + ']]').passed;
  expect(check('X-Bacon', '34,90')).toBe(true);
  expect(check('X-Salada', '34,90')).toBe(false);
  expect(check('X-Bacon', '41,25')).toBe(false);
});
vi.mock('@/server/auth', () => ({ requireTenantStoreAccess: vi.fn() }));
vi.mock('@/server/ai/config', () => ({
  readAiConfig: () => ({ provider: 'disabled' }),
  getAiBinding: vi.fn(),
}));
it('com a IA desativada, o PDF não sai para conversão', async () => {
  const { extractPdfText } = await import('@/server/ai');
  const { getAiBinding } = await import('@/server/ai/config');
  await expect(extractPdfText(new ArrayBuffer(4), 'menu.pdf')).resolves.toBeNull();
  expect(getAiBinding).not.toHaveBeenCalled();
});
it('usa o mesmo trecho no recibo e no voto de uma resposta longa', async () => {
  const { feedbackExcerpt, aiFeedbackInputSchema } = await import('@/domain/ai/feedback');
  const answer = feedbackExcerpt('a'.repeat(1999) + ' mais');
  expect(answer).toHaveLength(1999);
  expect(
    aiFeedbackInputSchema.parse({
      answer,
      question: '?',
      rating: 'UP',
      answerKey: 'chat:' + 'a'.repeat(64),
    }).answer,
  ).toBe(answer);
});
it('exige a loja exibida e verifica permissão no servidor', async () => {
  const id = '00000000-0000-4000-8000-000000000001';
  await expect(
    aiRequestContext(new Request('https://local.test'), 'VIEW_BASIC_REPORTS'),
  ).rejects.toThrow();
  vi.mocked(requireTenantStoreAccess).mockRejectedValueOnce(new Error('outra empresa'));
  await expect(
    aiRequestContext(
      new Request('https://local.test', { headers: { 'x-store-id': id } }),
      'MANAGE_CATALOG',
    ),
  ).rejects.toThrow('outra empresa');
  expect(requireTenantStoreAccess).toHaveBeenCalledWith(id, 'MANAGE_CATALOG');
});
it('limita o corpo mesmo sem content-length', async () => {
  await expect(
    boundedBody(new Request('https://local.test', { method: 'POST', body: '12345' }), 4),
  ).rejects.toThrow();
});
it('não usa tamanho, porcentagem ou código como preço', () => {
  const q = 'Açaí 500 ml para 22,90';
  expect(priceMentionedByOwner(q, 50000)).toBe(false);
  expect(priceMentionedByOwner(q, 2290)).toBe(true);
  expect(priceMentionedByOwner('cupom BOM10 de 20%', 2000)).toBe(false);
  expect(priceMentionedByOwner('cupom BOM10 de 20%', 1000)).toBe(false);
});
it('marca preços invertidos', () => {
  expect(
    parseMenuImportOutput(
      'Bebidas;Água;;8,00\nBebidas;Suco;;3,00',
      'Água 3,00\nSuco 8,00',
    ).rows.map((row) => row.priceInText),
  ).toEqual([false, false]);
});
it('recusa código e desconto incorretos', () => {
  for (const text of ['Use o cupom VENHA100 e ganhe 10%', 'Use o cupom VENHA10 e ganhe 50%'])
    expect(
      finishPromoText(
        text,
        { title: 'VENHA10', kind: 'COUPON', channel: 'WHATSAPP', benefit: '10%' },
        'https://local.test',
      ),
    ).toBe('');
});
it('recusa data impossível', () =>
  expect(
    parseToolCall('vendas_periodo', '{"inicio":"2026-02-31","fim":"2026-03-01"}'),
  ).toHaveProperty('error'));
it.each([
  '',
  'data: {"error":{"message":"falha"}}\n',
  'data: {"choices":[{"finish_reason":"length"}]}\n',
])('rejeita resposta interrompida %s', async (end) => {
  const s = readSseJson(new Response('data: {"response":"parcial"}\n' + end).body!, 1000);
  await s.next();
  await expect(s.next()).rejects.toThrow();
});
