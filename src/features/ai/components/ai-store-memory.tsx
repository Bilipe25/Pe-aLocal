'use client';
import { useAiScope } from '../scope';

import { useEffect, useState, type FormEvent } from 'react';
import { Brain, Loader2, Plus, X } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { STORE_MEMORY_MAX, STORE_MEMORY_MAX_CHARS } from '@/domain/ai/store-memory';
import { STORE_MEMORY_EVENT, type StoreMemoryChange } from '@/features/ai/assistant-events';
import {
  addStoreMemoryAction,
  removeStoreMemoryAction,
  type StoreMemoryDto,
} from '@/features/ai/memory-actions';
import { cn } from '@/lib/utils';

const EXAMPLES = [
  'Fechamos às segundas-feiras',
  'Nosso forte é o delivery à noite',
  'O carro-chefe é o X-Bacon',
];

/**
 * "O que a IA sabe da sua loja": frases curtas que entram em todas as
 * respostas do assistente. Só o dono edita.
 */
export function AiStoreMemory({
  initialItems,
  canEdit,
  className,
}: {
  initialItems: StoreMemoryDto[];
  canEdit: boolean;
  className?: string;
}) {
  const { storeId } = useAiScope();
  const [items, setItems] = useState(initialItems);
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const full = items.length >= STORE_MEMORY_MAX;

  // Anotações feitas (ou desfeitas) pelo chat aparecem aqui na hora.
  useEffect(() => {
    function onChange(event: Event) {
      const change = (event as CustomEvent<StoreMemoryChange>).detail;
      setItems((current) =>
        change.type === 'added'
          ? current.some((item) => item.id === change.item.id)
            ? current
            : [...current, change.item]
          : current.filter((item) => item.id !== change.id),
      );
    }
    window.addEventListener(STORE_MEMORY_EVENT, onChange);
    return () => window.removeEventListener(STORE_MEMORY_EVENT, onChange);
  }, []);

  async function add(event: FormEvent) {
    event.preventDefault();
    if (text.trim().length < 3) return;
    setSaving(true);
    const result = await addStoreMemoryAction(text, storeId).catch(() => ({
      success: false as const,
      error: { message: 'Falha na conexão. Confira os dados antes de repetir.' },
    }));
    setSaving(false);
    if (!result.success) {
      toast.error(result.error.message);
      return;
    }
    setItems((current) => [...current, result.data]);
    setText('');
  }

  async function remove(id: string) {
    setRemoving(id);
    const result = await removeStoreMemoryAction(id, storeId).catch(() => ({
      success: false as const,
      error: { message: 'Falha na conexão. Confira os dados antes de repetir.' },
    }));
    setRemoving(null);
    if (!result.success) {
      toast.error(result.error.message);
      return;
    }
    setItems((current) => current.filter((item) => item.id !== id));
  }

  return (
    <section
      className={cn('border-border bg-surface rounded-xl border p-4', className)}
      aria-labelledby="ai-memory-title"
    >
      <h2 id="ai-memory-title" className="flex items-center gap-2 font-bold">
        <Brain className="text-brand-600 size-5" aria-hidden="true" />O que a IA sabe da loja
      </h2>
      <p className="text-text-secondary mt-1 text-sm">
        Coisas que os números não mostram. A IA considera em todas as respostas. Também dá para
        pedir no chat: “lembre que…”.
      </p>

      {items.length > 0 ? (
        <ul className="mt-3 space-y-1.5">
          {items.map((item) => (
            <li
              key={item.id}
              className="bg-surface-secondary flex items-start gap-2 rounded-lg py-1.5 pr-1 pl-3 text-sm"
            >
              <span className="min-w-0 flex-1 py-1 break-words">{item.text}</span>
              {canEdit ? (
                <button
                  type="button"
                  onClick={() => remove(item.id)}
                  disabled={removing === item.id}
                  aria-label={`Esquecer: ${item.text}`}
                  className="text-text-tertiary hover:bg-surface hover:text-error focus-visible:ring-brand-500 flex size-8 shrink-0 items-center justify-center rounded-full focus-visible:ring-2 focus-visible:outline-none"
                >
                  {removing === item.id ? (
                    <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <X className="size-3.5" aria-hidden="true" />
                  )}
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-text-tertiary mt-3 text-sm">
          Nada anotado ainda. Ex.: {EXAMPLES.map((example) => `“${example}”`).join(', ')}.
        </p>
      )}

      {canEdit ? (
        full ? (
          <p className="text-text-tertiary mt-3 text-xs">
            Memória cheia ({STORE_MEMORY_MAX}). Apague uma anotação para incluir outra.
          </p>
        ) : (
          <form onSubmit={add} className="mt-3 flex gap-2">
            <label htmlFor="ai-memory-input" className="sr-only">
              Nova anotação para a IA
            </label>
            <input
              id="ai-memory-input"
              value={text}
              onChange={(event) => setText(event.target.value)}
              maxLength={STORE_MEMORY_MAX_CHARS}
              placeholder="Ex.: fechamos às segundas"
              className="border-border bg-surface focus-visible:ring-brand-500 h-10 min-w-0 flex-1 rounded-lg border px-3 text-base focus-visible:ring-2 focus-visible:outline-none sm:text-sm"
            />
            <Button
              type="submit"
              size="sm"
              className="h-10"
              disabled={saving || text.trim().length < 3}
            >
              {saving ? (
                <Loader2 className="animate-spin" aria-hidden="true" />
              ) : (
                <Plus aria-hidden="true" />
              )}
              Anotar
            </Button>
          </form>
        )
      ) : (
        <p className="text-text-tertiary mt-3 text-xs">Só o proprietário edita a memória.</p>
      )}
    </section>
  );
}
