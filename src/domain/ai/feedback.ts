import { z } from 'zod';

// 👍/👎 do lojista nas respostas do assistente.

export const AI_FEEDBACK_REASONS = {
  WRONG: 'Número ou dado errado',
  UNANSWERED: 'Não respondeu',
  TOO_LONG: 'Longa demais',
  OTHER: 'Outro motivo',
} as const;
export type AiFeedbackReason = keyof typeof AI_FEEDBACK_REASONS;

export function feedbackExcerpt(answer: string) {
  return answer.slice(0, 2000).trim();
}

export const aiFeedbackInputSchema = z.object({
  answerKey: z
    .string()
    .min(10)
    .max(200)
    .regex(/^[a-z.-]+:[a-f0-9]{64}$/, 'Resposta inválida.'),
  rating: z.enum(['UP', 'DOWN']),
  reason: z.enum(['WRONG', 'UNANSWERED', 'TOO_LONG', 'OTHER']).nullish(),
  question: z.string().trim().max(500),
  answer: z.string().trim().min(1).max(2000),
});

export type AiFeedbackInput = z.infer<typeof aiFeedbackInputSchema>;
