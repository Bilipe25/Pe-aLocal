'use client';

import { useState } from 'react';
import { ThumbsDown, ThumbsUp } from 'lucide-react';
import { toast } from 'sonner';

import { feedbackExcerpt, AI_FEEDBACK_REASONS, type AiFeedbackReason } from '@/domain/ai/feedback';
import { sendAiFeedbackAction } from '@/features/ai/memory-actions';
import { cn } from '@/lib/utils';

/**
 * 👍/👎 numa resposta. O 👎 pede o motivo (um toque) e tira a resposta do
 * cache, para a mesma pergunta não voltar igual.
 */
export function AiAnswerFeedback({
  answerKey,
  question,
  answer,
  value,
  onChange,
}: {
  answerKey: string;
  question: string;
  answer: string;
  value?: 'up' | 'down';
  onChange: (value: 'up' | 'down') => void;
}) {
  const [askingReason, setAskingReason] = useState(false);
  const [sending, setSending] = useState(false);

  async function send(rating: 'UP' | 'DOWN', reason?: AiFeedbackReason) {
    setSending(true);
    const result = await sendAiFeedbackAction({
      answerKey,
      rating,
      reason: reason ?? null,
      question: question.slice(0, 500),
      answer: feedbackExcerpt(answer),
    }).catch(() => ({
      success: false as const,
      error: { message: 'Falha na conexão. Confira os dados antes de repetir.' },
    }));
    setSending(false);
    if (!result.success) {
      toast.error(result.error.message);
      return;
    }
    setAskingReason(false);
    onChange(rating === 'UP' ? 'up' : 'down');
    if (rating === 'DOWN')
      toast.success('Obrigado! Na próxima, essa pergunta ganha uma resposta nova.');
  }

  if (askingReason) {
    return (
      <div
        className="flex flex-wrap items-center gap-1.5"
        role="group"
        aria-label="O que deu errado?"
      >
        <span className="text-text-tertiary text-xs">O que deu errado?</span>
        {(Object.keys(AI_FEEDBACK_REASONS) as AiFeedbackReason[]).map((reason) => (
          <button
            key={reason}
            type="button"
            disabled={sending}
            onClick={() => send('DOWN', reason)}
            className="border-border hover:bg-surface-secondary focus-visible:ring-brand-500 min-h-8 rounded-full border px-2.5 text-xs focus-visible:ring-2 focus-visible:outline-none disabled:opacity-50"
          >
            {AI_FEEDBACK_REASONS[reason]}
          </button>
        ))}
      </div>
    );
  }

  return (
    <div className="flex items-center gap-1" role="group" aria-label="Esta resposta ajudou?">
      <button
        type="button"
        disabled={sending || value === 'up'}
        onClick={() => send('UP')}
        aria-pressed={value === 'up'}
        aria-label="Resposta boa"
        className={cn(
          'focus-visible:ring-brand-500 flex size-8 items-center justify-center rounded-full focus-visible:ring-2 focus-visible:outline-none',
          value === 'up'
            ? 'bg-success-light text-success'
            : 'text-text-tertiary hover:bg-surface-secondary',
        )}
      >
        <ThumbsUp className="size-3.5" aria-hidden="true" />
      </button>
      <button
        type="button"
        disabled={sending || value === 'down'}
        onClick={() => setAskingReason(true)}
        aria-pressed={value === 'down'}
        aria-label="Resposta ruim"
        className={cn(
          'focus-visible:ring-brand-500 flex size-8 items-center justify-center rounded-full focus-visible:ring-2 focus-visible:outline-none',
          value === 'down'
            ? 'bg-error-light text-error'
            : 'text-text-tertiary hover:bg-surface-secondary',
        )}
      >
        <ThumbsDown className="size-3.5" aria-hidden="true" />
      </button>
      {value ? <span className="text-text-tertiary text-xs">Obrigado pelo retorno</span> : null}
    </div>
  );
}
