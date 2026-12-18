/**
 * Golden set do assistente: roda as perguntas fixas contra o modelo e confere
 * as respostas (números só da ficha, ação certa, tamanho).
 *
 *   npm run ai:golden                 # todas as perguntas
 *   npm run ai:golden -- lembrar      # só os casos cujo id contém "lembrar"
 *
 * Usa um endpoint compatível com OpenAI (Chat Completions):
 *  - Workers AI: CLOUDFLARE_ACCOUNT_ID + CLOUDFLARE_API_TOKEN (token com Workers AI);
 *  - ou outro provedor: AI_OPENAI_BASE_URL + AI_OPENAI_API_KEY.
 * Modelo: AI_GOLDEN_MODEL (padrão: AI_TEXT_MODEL ou o Gemma do projeto).
 * Gasta ~1 chamada por caso (uns 10 no total), fora da cota das lojas.
 */
import { config as loadEnv } from 'dotenv';

import {
  checkGoldenAnswer,
  GOLDEN_CASES,
  GOLDEN_FACTS,
  type GoldenResult,
} from '../src/domain/ai/golden-set';
import { buildAskPrompt } from '../src/domain/ai/store-insights';

loadEnv({ path: '.env.local' });
loadEnv();

const DEFAULT_MODEL = '@cf/google/gemma-4-26b-a4b-it';

function endpoint() {
  const account = process.env.CLOUDFLARE_ACCOUNT_ID;
  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (account && token) {
    return {
      url: `https://api.cloudflare.com/client/v4/accounts/${account}/ai/v1/chat/completions`,
      key: token,
      model: process.env.AI_GOLDEN_MODEL ?? process.env.AI_TEXT_MODEL ?? DEFAULT_MODEL,
      workersAi: true,
    };
  }
  const base = process.env.AI_OPENAI_BASE_URL;
  const key = process.env.AI_OPENAI_API_KEY;
  if (base && key) {
    return {
      url: `${base.replace(/\/$/, '')}/chat/completions`,
      key,
      model: process.env.AI_GOLDEN_MODEL ?? process.env.AI_FALLBACK_MODEL ?? 'gpt-4o-mini',
      workersAi: false,
    };
  }
  throw new Error(
    'Configure CLOUDFLARE_ACCOUNT_ID + CLOUDFLARE_API_TOKEN ou AI_OPENAI_BASE_URL + AI_OPENAI_API_KEY.',
  );
}

async function ask(question: string, target: ReturnType<typeof endpoint>) {
  const prompt = buildAskPrompt(GOLDEN_FACTS, { question, history: [] }, { actions: true });
  const response = await fetch(target.url, {
    method: 'POST',
    headers: { authorization: `Bearer ${target.key}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      model: target.model,
      messages: [{ role: 'system', content: prompt.system }, ...prompt.messages],
      max_tokens: prompt.maxTokens,
      temperature: 0,
      ...(target.workersAi ? { chat_template_kwargs: { enable_thinking: false } } : {}),
    }),
  });
  if (!response.ok)
    throw new Error(`HTTP ${response.status}: ${(await response.text()).slice(0, 300)}`);
  const data = (await response.json()) as { choices?: Array<{ message?: { content?: string } }> };
  return data.choices?.[0]?.message?.content ?? '';
}

async function main() {
  const target = endpoint();
  const filter = process.argv[2];
  const cases = GOLDEN_CASES.filter((item) => !filter || item.id.includes(filter));
  console.log(`Golden set: ${cases.length} casos · modelo ${target.model}\n`);

  const results: GoldenResult[] = [];
  for (const testCase of cases) {
    try {
      const answer = await ask(testCase.question, target);
      const result = checkGoldenAnswer(testCase, answer);
      results.push(result);
      console.log(`${result.passed ? '✔' : '✘'} ${testCase.id} — ${testCase.question}`);
      if (!result.passed) {
        for (const failure of result.failures) console.log(`    · ${failure}`);
        console.log(`    resposta: ${answer.replace(/\s+/g, ' ').slice(0, 300)}`);
      }
    } catch (error) {
      results.push({ id: testCase.id, passed: false, failures: ['erro na chamada'] });
      console.log(`✘ ${testCase.id} — ${error instanceof Error ? error.message : error}`);
    }
  }

  const passed = results.filter((result) => result.passed).length;
  console.log(`\n${passed}/${results.length} passaram.`);
  process.exitCode = passed === results.length ? 0 : 1;
}

void main();
