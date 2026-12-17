import { describe, expect, it, vi } from 'vitest';

import { aiDailyLimit, aiPlanTier } from '@/domain/ai/limits';
import { estimateAiUsage } from '@/domain/ai/models';
import {
  aiWritingInputSchema,
  buildWritingPrompt,
  cleanWritingOutput,
  writingInputProblem,
} from '@/domain/ai/writing';
import { readAiConfig } from '@/server/ai/config';
import { OpenAiCompatibleProvider } from '@/server/ai/providers/openai-compatible';
import { readProviderText, readProviderUsage } from '@/server/ai/providers/response';
import { WorkersAiProvider } from '@/server/ai/providers/workers-ai';
import { AiProviderError } from '@/server/ai/types';

vi.mock('@opennextjs/cloudflare', () => ({
  getCloudflareContext: () => {
    throw new Error('no context');
  },
}));

describe('custo e cota da IA', () => {
  it('estima neurons pelo preço oficial do modelo', () => {
    // gemma-4: 3.000 tokens de entrada + 300 de saída ≈ 36 neurons.
    expect(estimateAiUsage('@cf/google/gemma-4-26b-a4b-it', 3000, 300).neurons).toBe(36);
    // Modelo desconhecido usa o preço mais alto, para o teto não estourar.
    expect(estimateAiUsage('@cf/x/desconhecido', 3000, 300).neurons).toBeGreaterThan(100);
  });

  it('dá a cota diária pela faixa do plano', () => {
    expect(aiPlanTier(null)).toBe('ESSENTIAL');
    expect(aiPlanTier({ posEnabled: true })).toBe('PROFESSIONAL');
    expect(aiPlanTier({ advancedReportsEnabled: true, loyaltyEnabled: true })).toBe('COMPLETE');
    expect(aiDailyLimit({})).toBe(10);
    expect(aiDailyLimit({ customerRelationshipEnabled: true })).toBe(60);
  });
});

describe('pedido de escrita', () => {
  const parse = (input: object) => aiWritingInputSchema.parse(input);

  it('monta um pedido curto com o contexto do formulário', () => {
    const prompt = buildWritingPrompt(
      parse({ kind: 'PRODUCT_DESCRIPTION', name: 'X-Bacon', extra: 'Hambúrgueres', current: '' }),
      'Burger do Zé',
    );
    expect(prompt.user).toContain('Produto: X-Bacon');
    expect(prompt.user).toContain('Categoria: Hambúrgueres');
    expect(prompt.user).toContain('sem citar ingredientes');
    expect(prompt.user).not.toContain('Burger do Zé');
    expect(prompt.system.length + prompt.user.length).toBeLessThan(900);
    expect(prompt.temperature).toBe(0.6);
  });

  it('"gerar outra" pede outra versão com mais criatividade', () => {
    const prompt = buildWritingPrompt(
      parse({ kind: 'CATEGORY_DESCRIPTION', name: 'Porções', variant: 2 }),
      'Burger do Zé',
    );
    expect(prompt.user).toContain('versão diferente');
    expect(prompt.temperature).toBeGreaterThan(0.6);
  });

  it('exige o nome, menos no "sobre a loja"', () => {
    expect(writingInputProblem(parse({ kind: 'PRODUCT_DESCRIPTION', name: '' }))).toMatch(/nome/);
    expect(writingInputProblem(parse({ kind: 'STORE_DESCRIPTION' }))).toBeNull();
  });

  it('limpa a resposta do modelo', () => {
    expect(cleanWritingOutput('<think>pensando</think>\n"Descrição: **Pão** macio."', 100)).toBe(
      'Pão macio.',
    );
    const long =
      'Hambúrguer suculento com bacon crocante. Acompanha molho especial da casa e muito mais.';
    expect(cleanWritingOutput(long, 50)).toBe('Hambúrguer suculento com bacon crocante.');
    expect(cleanWritingOutput('palavra '.repeat(20), 30).endsWith('…')).toBe(true);
  });
});

describe('provedores de IA', () => {
  it('lê os formatos de resposta do Workers AI e da OpenAI', () => {
    expect(readProviderText({ response: 'a' })).toBe('a');
    expect(readProviderText({ choices: [{ message: { content: 'b' } }] })).toBe('b');
    expect(
      readProviderText({
        output: [
          { type: 'reasoning', content: [{ type: 'reasoning_text', text: 'x' }] },
          { type: 'message', content: [{ type: 'output_text', text: 'c' }] },
        ],
      }),
    ).toBe('c');
    expect(readProviderUsage({ usage: { prompt_tokens: 10, completion_tokens: 2 } })).toEqual({
      input: 10,
      output: 2,
    });
  });

  it('Workers AI: desliga o raciocínio do Gemma 4, lê os neurons e usa o AI Gateway', async () => {
    const run = vi.fn().mockResolvedValue({
      choices: [{ message: { content: 'Texto' } }],
      usage: { prompt_tokens: 40, completion_tokens: 8, neurons: 1.4 },
    });
    const provider = new WorkersAiProvider(
      { run } as unknown as Ai,
      '@cf/google/gemma-4-26b-a4b-it',
      'pedidolocal',
    );
    const result = await provider.generateText({
      messages: [
        { role: 'system', content: 'S' },
        { role: 'user', content: 'U' },
      ],
      maxTokens: 50,
      temperature: 0.5,
    });
    expect(result).toMatchObject({ text: 'Texto', inputTokens: 40, outputTokens: 8, neurons: 1.4 });
    const [, input, options] = run.mock.calls[0]!;
    expect(input.chat_template_kwargs).toEqual({ enable_thinking: false });
    expect(input.messages[1].content).toBe('U');
    expect(input.max_tokens).toBe(50);
    expect(options.gateway.id).toBe('pedidolocal');
  });

  it('Workers AI: erro de limite vira PROVIDER_LIMIT', async () => {
    const provider = new WorkersAiProvider(
      {
        run: vi.fn().mockRejectedValue(new Error('4006: daily free allocation of 10,000 neurons')),
      } as unknown as Ai,
      '@cf/openai/gpt-oss-20b',
      null,
    );
    await expect(
      provider.generateText({
        messages: [{ role: 'user', content: 'U' }],
        maxTokens: 5,
        temperature: 0,
      }),
    ).rejects.toMatchObject({ code: 'PROVIDER_LIMIT' });
  });

  it('API compatível com OpenAI: envia o pedido e lê a resposta', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ choices: [{ message: { content: 'Oi' } }] }), {
        status: 200,
      }),
    );
    const provider = new OpenAiCompatibleProvider(
      'https://api.exemplo.com/v1',
      'k',
      'm',
      fetchImpl,
    );
    const result = await provider.generateText({
      messages: [{ role: 'user', content: 'Olá' }],
      maxTokens: 20,
      temperature: 0.3,
    });
    expect(result.text).toBe('Oi');
    expect(result.inputTokens).toBeGreaterThan(0);
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe('https://api.exemplo.com/v1/chat/completions');
    expect(JSON.parse(init.body)).toMatchObject({ model: 'm', max_tokens: 20 });
    expect(init.headers.authorization).toBe('Bearer k');
  });

  it('API compatível com OpenAI: HTTP 429 vira PROVIDER_LIMIT', async () => {
    const provider = new OpenAiCompatibleProvider(
      'https://api.exemplo.com/v1',
      'k',
      'm',
      vi.fn().mockResolvedValue(new Response('{}', { status: 429 })),
    );
    const error = await provider
      .generateText({ messages: [{ role: 'user', content: 'x' }], maxTokens: 5, temperature: 0 })
      .catch((caught) => caught);
    expect(error).toBeInstanceOf(AiProviderError);
    expect(error.code).toBe('PROVIDER_LIMIT');
  });

  it('configuração: provedor inválido desliga a IA e a chave só vale com a URL', () => {
    expect(readAiConfig({ AI_PROVIDER: 'outro' }).provider).toBe('disabled');
    const config = readAiConfig({
      AI_PROVIDER: 'openai-compatible',
      AI_TEXT_MODEL: 'gpt-x',
      AI_OPENAI_BASE_URL: 'https://gateway.ai.cloudflare.com/v1/conta/gw/compat/',
      AI_OPENAI_API_KEY: 'k',
    });
    expect(config.openAiCompatible?.baseUrl).toBe(
      'https://gateway.ai.cloudflare.com/v1/conta/gw/compat',
    );
    expect(readAiConfig({}).textModel).toBe('@cf/google/gemma-4-26b-a4b-it');
    expect(readAiConfig({}).dailyNeuronBudget).toBe(9000);
    // Reserva paga: desligada por padrão, teto de US$ 1/dia e preço conservador.
    expect(readAiConfig({}).fallbackModel).toBeNull();
    expect(readAiConfig({}).paidDailyBudgetUsd).toBe(1);
    expect(readAiConfig({}).paidPricing).toEqual({ inputUsdPerMillion: 1, outputUsdPerMillion: 4 });
    expect(
      readAiConfig({
        AI_FALLBACK_MODEL: ' gpt-4.1-mini ',
        AI_PAID_DAILY_BUDGET_USD: '2.5',
        AI_PAID_PRICE_INPUT_PER_M: '0.4',
        AI_PAID_PRICE_OUTPUT_PER_M: 'abc',
      }),
    ).toMatchObject({
      fallbackModel: 'gpt-4.1-mini',
      paidDailyBudgetUsd: 2.5,
      paidPricing: { inputUsdPerMillion: 0.4, outputUsdPerMillion: 4 },
    });
  });
});
