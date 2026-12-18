'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import { Loader2, Mic, RotateCcw, SendHorizontal, Sparkles, Square, X } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import type { AssistantActionProposal } from '@/domain/ai/assistant-actions';
import { suggestionsForPath } from '@/domain/ai/chat-format';
import { VOICE_MAX_SECONDS } from '@/domain/ai/voice';
import { askAssistantStream, AskStreamError } from '@/features/ai/ask-stream';
import { AiActionCard } from '@/features/ai/components/ai-action-card';
import { AiAnswerFeedback } from '@/features/ai/components/ai-answer-feedback';
import { AiQuotaNotice, AiQuotaPill } from '@/features/ai/components/ai-quota';
import { AiRichText, AiScreenLinks } from '@/features/ai/components/ai-rich-text';
import { useVoiceInput } from '@/features/ai/use-voice-input';
import { cn } from '@/lib/utils';

function formatSeconds(total: number) {
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  /** Ação sugerida pela IA e conferida pelo servidor (o dono confirma). */
  actions?: AssistantActionProposal[];
  status?: 'streaming' | 'stopped';
  /** Aviso enquanto o assistente consulta dados (ferramentas). */
  statusText?: string;
  /** Identifica a resposta guardada no servidor (para 👍/👎). */
  answerKey?: string;
  /** A pergunta que gerou esta resposta (vai junto do 👍/👎). */
  question?: string;
  feedback?: 'up' | 'down';
}

interface StoredChat {
  savedAt: number;
  messages: ChatMessage[];
}

/** A conversa fica no aparelho por até 12 horas (some no dia seguinte). */
const STORAGE_TTL_MS = 12 * 60 * 60 * 1000;
const MAX_STORED_MESSAGES = 30;

function storageKey(storeId: string) {
  return `pedidolocal.ai-chat.v1.${storeId}`;
}

function readStoredChat(storeId: string): string | null {
  try {
    return window.localStorage.getItem(storageKey(storeId));
  } catch {
    return null;
  }
}

function subscribeStorage(onChange: () => void) {
  window.addEventListener('storage', onChange);
  return () => window.removeEventListener('storage', onChange);
}

function parseStoredChat(raw: string | null): ChatMessage[] {
  if (!raw) return [];
  try {
    const stored = JSON.parse(raw) as StoredChat;
    if (!Array.isArray(stored.messages) || Date.now() - stored.savedAt > STORAGE_TTL_MS) return [];
    return stored.messages.filter(
      (message) =>
        (message.role === 'user' || message.role === 'assistant') &&
        typeof message.content === 'string' &&
        message.status !== 'streaming',
    );
  } catch {
    return [];
  }
}

function saveChat(storeId: string, messages: ChatMessage[]) {
  try {
    if (messages.length === 0) {
      window.localStorage.removeItem(storageKey(storeId));
      return;
    }
    // Ações não voltam depois: o cardápio pode ter mudado desde então.
    const stored: StoredChat = {
      savedAt: Date.now(),
      messages: messages
        .slice(-MAX_STORED_MESSAGES)
        .map(({ id, role, content, status, answerKey, question, feedback }) => ({
          id,
          role,
          content,
          status,
          answerKey,
          question,
          feedback,
        })),
    };
    window.localStorage.setItem(storageKey(storeId), JSON.stringify(stored));
  } catch {
    // Sem espaço ou modo privado: a conversa só não fica salva.
  }
}

function newId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function TypingDots() {
  return (
    <span className="ai-typing inline-flex items-center gap-1" aria-hidden="true">
      <span />
      <span />
      <span />
    </span>
  );
}

export interface AiStoreChatProps {
  storeId: string;
  /** Perguntas que restam hoje; `null` enquanto carrega. */
  initialRemaining: number | null;
  initialLimit?: number;
  /** "page": tela Assistente; "panel": aberto por cima de qualquer tela. */
  variant?: 'page' | 'panel';
  /** Tela em que o lojista está (sugestões e atalhos combinam com ela). */
  currentPath?: string;
  /** Painel: fechar (e fechar ao abrir um atalho). */
  onClose?: () => void;
  /** Pergunta para fazer assim que abrir (o lojista tocou num alerta). */
  autoAsk?: string | null;
}

/**
 * "Pergunte à sua loja": respostas curtas sobre os números do painel, que
 * aparecem enquanto são escritas. A conversa fica salva neste aparelho e cada
 * pergunta usa 1 pedido da cota de IA do dia (a mesma pergunta repetida com os
 * mesmos números volta guardada, sem gastar).
 */
export function AiStoreChat({
  storeId,
  initialRemaining,
  initialLimit,
  variant = 'page',
  currentPath = '',
  onClose,
  autoAsk = null,
}: AiStoreChatProps) {
  // A conversa salva só é lida no navegador (no servidor começa vazia).
  const storedRaw = useSyncExternalStore(
    subscribeStorage,
    () => readStoredChat(storeId),
    () => null,
  );
  const storedMessages = useMemo(() => parseStoredChat(storedRaw), [storedRaw]);
  // Depois da primeira mudança, a conversa da tela manda.
  const [ownMessages, setOwnMessages] = useState<ChatMessage[] | null>(null);
  const messages = ownMessages ?? storedMessages;
  const setMessages = useCallback(
    (update: (current: ChatMessage[]) => ChatMessage[]) =>
      setOwnMessages((current) => update(current ?? storedMessages)),
    [storedMessages],
  );
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  // A cota chega pelo painel (quando abre) e é atualizada a cada resposta.
  const [quotaOverride, setQuotaOverride] = useState<{ remaining: number; limit: number } | null>(
    null,
  );
  const remaining = quotaOverride?.remaining ?? initialRemaining;
  const limit = quotaOverride?.limit ?? initialLimit ?? null;
  const abortRef = useRef<AbortController | null>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const outOfQuota = remaining !== null && remaining <= 0;
  const suggestions = suggestionsForPath(currentPath);
  const isPanel = variant === 'panel';

  useEffect(() => {
    if (ownMessages && !loading) saveChat(storeId, ownMessages);
  }, [loading, ownMessages, storeId]);

  useEffect(() => () => abortRef.current?.abort(), []);

  // Pergunta de um alerta: feita uma vez, logo depois de abrir.
  const autoAskedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!autoAsk || autoAskedRef.current === autoAsk) return;
    const timer = setTimeout(() => {
      autoAskedRef.current = autoAsk;
      void ask(autoAsk);
    }, 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só quando chega uma pergunta nova
  }, [autoAsk]);

  // Acompanha a resposta enquanto ela chega, sem animação para não pular.
  useEffect(() => {
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [messages, loading]);

  const resizeInput = useCallback(() => {
    const input = inputRef.current;
    if (!input) return;
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight, 128)}px`;
  }, []);

  useEffect(resizeInput, [question, resizeInput]);

  function updateAssistant(id: string, patch: Partial<ChatMessage>) {
    setMessages((current) =>
      current.map((message) => (message.id === id ? { ...message, ...patch } : message)),
    );
  }

  async function ask(text: string) {
    const trimmed = text.trim();
    if (trimmed.length < 3 || loading || outOfQuota) return;
    const history = messages
      .filter((message) => message.status !== 'streaming' && message.content)
      .slice(-20)
      .map(({ role, content }) => ({ role, content: content.slice(0, 1200) }));
    const userMessage: ChatMessage = { id: newId(), role: 'user', content: trimmed };
    const assistantId = newId();
    setMessages((current) => [
      ...current,
      userMessage,
      { id: assistantId, role: 'assistant', content: '', status: 'streaming' },
    ]);
    setQuestion('');
    setLoading(true);

    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const done = await askAssistantStream(
        { question: trimmed, history },
        {
          signal: controller.signal,
          onDelta: (partial) =>
            updateAssistant(assistantId, { content: partial, statusText: undefined }),
          onStatus: (statusText) => updateAssistant(assistantId, { statusText }),
        },
      );
      updateAssistant(assistantId, {
        content: done.text,
        actions: done.actions ?? [],
        status: undefined,
        statusText: undefined,
        answerKey: done.answerKey,
        question: trimmed,
      });
      setQuotaOverride({ remaining: done.quota.remaining, limit: done.quota.limit });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        // Parou: fica o que já tinha chegado.
        setMessages((current) =>
          current.flatMap((message) => {
            if (message.id !== assistantId) return [message];
            return message.content ? [{ ...message, status: 'stopped' as const }] : [];
          }),
        );
      } else {
        // Devolve a pergunta ao campo para tentar de novo sem redigitar.
        setMessages((current) =>
          current.filter((message) => message.id !== assistantId && message.id !== userMessage.id),
        );
        setQuestion(trimmed);
        toast.error(
          error instanceof AskStreamError ? error.message : 'Não foi possível perguntar.',
        );
      }
    } finally {
      abortRef.current = null;
      setLoading(false);
    }
  }

  function stop() {
    abortRef.current?.abort();
  }

  // Ditado: com o campo vazio, o botão vira microfone (como no WhatsApp). O
  // texto reconhecido já vai como pergunta; ações continuam pedindo confirmação.
  const voice = useVoiceInput({
    onText: (text) => {
      if (text.length < 3) setQuestion(text);
      else void ask(text);
    },
    onError: (message) => toast.error(message),
  });
  const showMic = voice.supported && !loading && !outOfQuota && question.trim().length === 0;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (loading) stop();
    else void ask(question);
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void ask(question);
    }
  }

  function reset() {
    stop();
    setMessages(() => []);
    inputRef.current?.focus();
  }

  return (
    <div
      className={cn(
        'flex min-h-0 flex-col',
        isPanel
          ? 'h-full'
          : 'border-border bg-surface h-[calc(100dvh-17rem)] min-h-[26rem] rounded-xl border xl:h-[calc(100dvh-15rem)]',
      )}
    >
      <div className="border-border flex min-h-14 items-center gap-2 border-b px-3 sm:px-4">
        {isPanel ? (
          <h2 className="flex min-w-0 flex-1 items-center gap-2 font-bold">
            <Sparkles className="text-brand-600 size-5 shrink-0" aria-hidden="true" />
            Assistente
          </h2>
        ) : (
          <span className="flex-1" />
        )}
        <AiQuotaPill remaining={remaining} limit={limit} />
        {messages.length > 0 && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={reset}
            aria-label="Nova conversa"
          >
            <RotateCcw aria-hidden="true" />
            <span className="max-sm:sr-only">Nova conversa</span>
          </Button>
        )}
        {onClose && (
          <Button
            type="button"
            size="icon"
            variant="ghost"
            onClick={onClose}
            aria-label="Fechar assistente"
          >
            <X aria-hidden="true" />
          </Button>
        )}
      </div>

      <div
        ref={logRef}
        className="flex-1 space-y-4 overflow-y-auto overscroll-contain px-3 py-4 sm:px-4"
        role="log"
        aria-live="polite"
        aria-busy={loading}
        aria-label="Conversa com o assistente"
      >
        {messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center px-2 text-center">
            <span className="bg-brand-50 text-brand-600 flex size-12 items-center justify-center rounded-2xl">
              <Sparkles className="size-6" aria-hidden="true" />
            </span>
            <p className="mt-3 font-bold">O que você quer saber hoje?</p>
            <p className="text-text-secondary mt-1 max-w-sm text-sm">
              Vendas, produtos, horários e cardápio, com os números do seu painel. Também dá para
              pedir: &ldquo;pausa a batata frita&rdquo;.
            </p>
          </div>
        ) : (
          messages.map((message) =>
            message.role === 'user' ? (
              <div key={message.id} className="flex justify-end">
                <p className="bg-brand-600 max-w-[85%] rounded-2xl rounded-br-md px-3.5 py-2.5 text-[0.9375rem] leading-relaxed whitespace-pre-line text-white sm:text-sm">
                  <span className="sr-only">Você: </span>
                  {message.content}
                </p>
              </div>
            ) : (
              <div key={message.id} className="flex flex-col items-start gap-2">
                <div className="bg-surface-secondary text-text-primary max-w-[92%] rounded-2xl rounded-bl-md px-3.5 py-2.5 text-[0.9375rem] leading-relaxed sm:text-sm">
                  <span className="sr-only">Assistente: </span>
                  {message.content ? (
                    <>
                      <AiRichText text={message.content} />
                      {message.status === 'streaming' && (
                        <span className="ai-caret" aria-hidden="true" />
                      )}
                    </>
                  ) : (
                    <span className="text-text-secondary flex items-center gap-2">
                      <TypingDots /> {message.statusText ?? 'Olhando seus números…'}
                    </span>
                  )}
                </div>
                {message.status === 'stopped' && (
                  <p className="text-text-tertiary text-xs">Resposta interrompida.</p>
                )}
                {!message.status && (
                  <AiScreenLinks
                    text={message.content}
                    currentPath={currentPath}
                    onNavigate={onClose}
                  />
                )}
                {!message.status && message.answerKey ? (
                  <AiAnswerFeedback
                    answerKey={message.answerKey}
                    question={message.question ?? ''}
                    answer={message.content}
                    value={message.feedback}
                    onChange={(feedback) => updateAssistant(message.id, { feedback })}
                  />
                ) : null}
                {message.actions?.map((action) => (
                  <AiActionCard key={`${action.kind}-${action.targetId}`} action={action} />
                ))}
              </div>
            ),
          )
        )}
      </div>

      {messages.length === 0 && (
        <div
          className="flex [scrollbar-width:none] gap-2 overflow-x-auto px-3 pb-2 sm:flex-wrap sm:px-4 [&::-webkit-scrollbar]:hidden"
          aria-label="Sugestões de pergunta"
        >
          {suggestions.map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              onClick={() => void ask(suggestion)}
              disabled={loading || outOfQuota}
              className="border-border bg-surface hover:bg-surface-secondary focus-visible:ring-brand-500 min-h-10 shrink-0 rounded-full border px-3.5 text-left text-sm whitespace-nowrap focus-visible:ring-2 focus-visible:outline-none disabled:opacity-50 sm:whitespace-normal"
            >
              {suggestion}
            </button>
          ))}
        </div>
      )}

      <AiQuotaNotice remaining={remaining} limit={limit} className="mx-3 mb-2 sm:mx-4" />

      <form
        onSubmit={submit}
        className="border-border border-t px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-4"
      >
        <label htmlFor={`ai-question-${variant}`} className="sr-only">
          Sua pergunta
        </label>
        <div className="border-border bg-surface focus-within:border-brand-500 focus-within:ring-brand-100 flex items-end gap-2 rounded-2xl border py-1.5 pr-1.5 pl-3.5 focus-within:ring-2">
          <textarea
            ref={inputRef}
            id={`ai-question-${variant}`}
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            onKeyDown={onKeyDown}
            placeholder={outOfQuota ? 'Cota de IA de hoje esgotada' : 'Pergunte sobre a sua loja…'}
            maxLength={300}
            rows={1}
            enterKeyHint="send"
            disabled={outOfQuota}
            // 16px no celular: o iPhone não dá zoom ao tocar no campo.
            className={cn(
              'placeholder:text-text-muted max-h-32 min-h-9 flex-1 resize-none bg-transparent py-1.5 text-base leading-6 focus:outline-none disabled:cursor-not-allowed sm:text-sm',
              voice.state !== 'idle' && 'hidden',
            )}
          />
          {voice.state !== 'idle' ? (
            <>
              <p
                role="status"
                aria-live="polite"
                className="text-text-secondary flex min-h-9 flex-1 items-center gap-2 py-1.5 text-sm"
              >
                {voice.state === 'recording' ? (
                  <>
                    <span
                      className="bg-error size-2.5 animate-pulse rounded-full"
                      aria-hidden="true"
                    />
                    Ouvindo… <span className="tabular-nums">{formatSeconds(voice.seconds)}</span>
                    <span className="text-text-muted">de {formatSeconds(VOICE_MAX_SECONDS)}</span>
                  </>
                ) : (
                  <>
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Entendendo o
                    áudio…
                  </>
                )}
              </p>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-9 shrink-0 rounded-xl"
                onClick={voice.cancel}
                aria-label="Cancelar ditado"
              >
                <X aria-hidden="true" />
              </Button>
              {voice.state === 'recording' ? (
                <Button
                  type="button"
                  size="icon"
                  className="size-9 shrink-0 rounded-xl"
                  onClick={voice.stop}
                  aria-label="Parar e enviar o áudio"
                >
                  <SendHorizontal aria-hidden="true" />
                </Button>
              ) : null}
            </>
          ) : showMic ? (
            <Button
              type="button"
              size="icon"
              className="size-9 shrink-0 rounded-xl"
              onClick={() => void voice.start()}
              aria-label="Ditar a pergunta por voz"
            >
              <Mic aria-hidden="true" />
            </Button>
          ) : (
            <Button
              type="submit"
              size="icon"
              className="size-9 shrink-0 rounded-xl"
              disabled={!loading && (outOfQuota || question.trim().length < 3)}
              aria-label={loading ? 'Parar resposta' : 'Enviar pergunta'}
            >
              {loading ? (
                <Square className="size-3.5 fill-current" aria-hidden="true" />
              ) : (
                <SendHorizontal aria-hidden="true" />
              )}
            </Button>
          )}
        </div>
        <p className="text-text-tertiary mt-1.5 text-center text-[0.6875rem]">
          A IA pode errar: confira os números nos relatórios.
        </p>
      </form>
    </div>
  );
}
