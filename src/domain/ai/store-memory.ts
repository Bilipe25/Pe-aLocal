import { z } from 'zod';

// Memória da loja: frases curtas que o dono pede para a IA lembrar.

export const STORE_MEMORY_MAX = 12;
export const STORE_MEMORY_MAX_CHARS = 200;

export const storeMemoryTextSchema = z
  .string()
  .trim()
  .transform((value) => value.replace(/\s+/g, ' '))
  .pipe(
    z
      .string()
      .min(3, 'Escreva o que a IA deve lembrar.')
      .max(STORE_MEMORY_MAX_CHARS, `Use até ${STORE_MEMORY_MAX_CHARS} caracteres.`),
  );

/** Tira "lembre que", aspas e ponto final repetido do texto vindo do chat. */
export function normalizeMemoryText(raw: string) {
  const text = raw
    .replace(/^["“'\s]+|["”'\s]+$/g, '')
    .replace(/^(lembr[ae]r?|anot[ae]r?|guard[ae]r?)( (de|que|isso|isto))?[:,]?\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, STORE_MEMORY_MAX_CHARS);
  return text.charAt(0).toLocaleUpperCase('pt-BR') + text.slice(1);
}

/** Mesma anotação já salva (sem acento, caixa e pontuação)? */
export function isDuplicateMemory(text: string, existing: string[]) {
  const key = (value: string) =>
    value
      .toLocaleLowerCase('pt-BR')
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  const target = key(text);
  return existing.some((item) => key(item) === target);
}
