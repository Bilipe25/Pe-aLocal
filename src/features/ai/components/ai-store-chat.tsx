'use client';

import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Loader2, RotateCcw, SendHorizontal, Sparkles } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import type { AssistantActionProposal } from '@/domain/ai/assistant-actions';
import { AiActionCard } from '@/features/ai/components/ai-action-card';
import { askStoreAction } from '@/features/ai/insight-actions';
import { cn } from '@/lib/utils';

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  /** Ação sugerida pela IA e conferida pelo servidor (o dono confirma). */
  action?: AssistantActionProposal | null;
}

const SUGGESTIONS = [
  'Como está o dia de hoje?',
  'Como foram minhas vendas nesta semana?',
  'Quais produtos mais vendem?',
  'Qual é o meu horário de mais movimento?',
  'O que posso melhorar no meu cardápio?',
  'Para qual produto vale fazer uma promoção?',
];

/**
 * "Pergunte à sua loja": respostas curtas sobre os números do painel. A
 * conversa fica só nesta tela (não é salva) e cada pergunta usa 1 pedido da
 * cota de IA do dia, a menos que a mesma pergunta já tenha sido respondida.
 */
export function AiStoreChat({ initialRemaining }: { initialRemaining: number }) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [remaining, setRemaining] = useState(initialRemaining);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [messages, loading]);

  async function ask(text: string) {
    const trimmed = text.trim();
    if (trimmed.length < 3 || loading) return;
    const history = messages;
    setMessages([...history, { role: 'user', content: trimmed }]);
    setQuestion('');
    setLoading(true);
    const result = await askStoreAction({
      question: trimmed,
      history: history.map(({ role, content }) => ({ role, content })),
    });
    setLoading(false);
    if (!result.success) {
      // Devolve a pergunta ao campo para tentar de novo sem redigitar.
      setMessages(history);
      setQuestion(trimmed);
      toast.error(result.error.message);
      return;
    }
    setMessages([
      ...history,
      { role: 'user', content: trimmed },
      { role: 'assistant', content: result.data.text, action: result.data.action },
    ]);
    setRemaining(result.data.quota.remaining);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void ask(question);
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void ask(question);
    }
  }

  const outOfQuota = remaining <= 0;

  return (
    <div className="border-border bg-surface flex min-h-[28rem] flex-col rounded-xl border">
      <div
        className="flex-1 space-y-3 overflow-y-auto p-4"
        role="log"
        aria-live="polite"
        aria-label="Conversa com o assistente"
      >
        {messages.length === 0 ? (
          <div className="py-4">
            <p className="flex items-center gap-2 font-semibold">
              <Sparkles className="text-brand-600 size-5" aria-hidden="true" />
              Pergunte sobre vendas, produtos, horários e cardápio
            </p>
            <p className="text-text-secondary mt-1 text-sm">
              As respostas usam os números do seu painel dos últimos 30 dias. Experimente:
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              {SUGGESTIONS.map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  onClick={() => void ask(suggestion)}
                  disabled={loading || outOfQuota}
                  className="border-border hover:bg-surface-secondary focus-visible:ring-brand-500 min-h-10 rounded-full border px-3 text-left text-sm focus-visible:ring-2 focus-visible:outline-none disabled:opacity-50"
                >
                  {suggestion}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((message, index) => (
            <div
              key={index}
              className={cn(
                'flex flex-col gap-2',
                message.role === 'user' ? 'items-end' : 'items-start',
              )}
            >
              <p
                className={cn(
                  'max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-line',
                  message.role === 'user'
                    ? 'bg-brand-600 rounded-br-md text-white'
                    : 'bg-surface-secondary text-text-primary rounded-bl-md',
                )}
              >
                <span className="sr-only">
                  {message.role === 'user' ? 'Você: ' : 'Assistente: '}
                </span>
                {message.content}
              </p>
              {message.action ? <AiActionCard action={message.action} /> : null}
            </div>
          ))
        )}
        {loading && (
          <p className="text-text-secondary flex items-center gap-2 text-sm">
            <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Olhando seus números…
          </p>
        )}
        <div ref={endRef} />
      </div>

      <form onSubmit={submit} className="border-border space-y-2 border-t p-3">
        <label htmlFor="ai-question" className="sr-only">
          Sua pergunta
        </label>
        <div className="flex items-end gap-2">
          <Textarea
            id="ai-question"
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            onKeyDown={onKeyDown}
            placeholder={
              outOfQuota ? 'Cota de IA de hoje esgotada' : 'Ex.: quanto vendi esta semana?'
            }
            maxLength={300}
            rows={2}
            disabled={outOfQuota}
            className="min-h-11 flex-1 resize-none"
          />
          <Button
            type="submit"
            size="icon"
            disabled={loading || outOfQuota || question.trim().length < 3}
            aria-label="Enviar pergunta"
          >
            {loading ? (
              <Loader2 className="animate-spin" aria-hidden="true" />
            ) : (
              <SendHorizontal aria-hidden="true" />
            )}
          </Button>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-text-tertiary text-xs">
            A IA pode errar: confira os números nos relatórios.{' '}
            {remaining === 1 ? 'Resta 1 pergunta' : `Restam ${remaining} perguntas`} de IA hoje.
          </p>
          {messages.length > 0 && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setMessages([])}
              disabled={loading}
            >
              <RotateCcw aria-hidden="true" /> Nova conversa
            </Button>
          )}
        </div>
      </form>
    </div>
  );
}
