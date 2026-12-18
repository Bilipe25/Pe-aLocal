'use client';

import { useAiScope } from '../scope';
import { useId, useState } from 'react';
import { Check, Loader2, RefreshCw, X } from 'lucide-react';
import { AiMark } from '@/features/ai/components/ai-mark';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import type { AiWritingKind } from '@/domain/ai/writing';
import { generateWritingAction } from '@/features/ai/actions';

function readField(id: string): string {
  const element = document.getElementById(id);
  if (element instanceof HTMLSelectElement) {
    const option = element.selectedOptions[0];
    return option && option.value ? option.text.trim() : '';
  }
  if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
    return element.value.trim();
  }
  return '';
}

/** Troca o valor de um campo não controlado e avisa quem escuta o formulário. */
function writeField(id: string, value: string) {
  const element = document.getElementById(id);
  if (!(element instanceof HTMLTextAreaElement || element instanceof HTMLInputElement)) return;
  const prototype =
    element instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(element, value);
  element.dispatchEvent(new Event('input', { bubbles: true }));
  element.focus();
}

/**
 * "Escrever com IA" embaixo de um campo de texto. Lê o nome e os campos de
 * contexto do próprio formulário, mostra a sugestão e só troca o texto quando
 * o lojista escolhe "Usar".
 */
export function AiWritingAssist({
  kind,
  targetId,
  nameId,
  extraIds = [],
}: {
  kind: AiWritingKind;
  /** Campo que recebe o texto. */
  targetId: string;
  /** Campo com o nome do item (produto, categoria…). */
  nameId?: string;
  /** Campos com contexto extra (categoria, tipo de oferta…). */
  extraIds?: string[];
}) {
  const regionId = useId();
  const [loading, setLoading] = useState(false);
  const [suggestion, setSuggestion] = useState<string | null>(null);
  const [variant, setVariant] = useState(0);
  const [remaining, setRemaining] = useState<number | null>(null);

  if (!useAiScope().enabled) return null;
  async function generate(nextVariant: number) {
    setLoading(true);
    const result = await generateWritingAction({
      kind,
      name: nameId ? readField(nameId) : '',
      current: readField(targetId),
      extra: extraIds.map(readField).filter(Boolean).join(' · '),
      variant: nextVariant,
    }).catch(() => ({
      success: false as const,
      error: { message: 'Falha na conexão. Confira os dados antes de repetir.' },
    }));
    setLoading(false);
    if (!result.success) {
      toast.error(result.error.message);
      return;
    }
    setVariant(nextVariant);
    setSuggestion(result.data.text);
    setRemaining(result.data.quota.remaining);
  }

  function apply() {
    if (!suggestion) return;
    writeField(targetId, suggestion);
    setSuggestion(null);
  }

  return (
    <div className="space-y-2">
      {!suggestion && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => generate(0)}
          disabled={loading}
          aria-controls={regionId}
          className="text-brand-600 -ml-2"
        >
          {loading ? (
            <Loader2 className="animate-spin" aria-hidden="true" />
          ) : (
            <AiMark aria-hidden="true" />
          )}
          {loading ? 'Escrevendo…' : 'Escrever com IA'}
        </Button>
      )}

      <div id={regionId} aria-live="polite">
        {suggestion && (
          <div className="border-brand-200 bg-brand-50 space-y-3 rounded-lg border p-3">
            <p className="text-text-secondary flex items-center gap-1.5 text-xs font-medium">
              <AiMark className="h-3.5 w-3.5" aria-hidden="true" /> Sugestão da IA
            </p>
            <p className="text-text-primary text-sm">{suggestion}</p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" onClick={apply}>
                <Check aria-hidden="true" /> Usar texto
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => generate(variant + 1)}
                disabled={loading}
              >
                {loading ? (
                  <Loader2 className="animate-spin" aria-hidden="true" />
                ) : (
                  <RefreshCw aria-hidden="true" />
                )}
                Gerar outra
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setSuggestion(null)}
                aria-label="Descartar sugestão"
              >
                <X aria-hidden="true" /> Descartar
              </Button>
            </div>
            <p className="text-text-tertiary text-xs">
              A IA pode errar: revise antes de salvar.
              {remaining !== null &&
                ` ${remaining === 1 ? 'Resta 1 pedido' : `Restam ${remaining} pedidos`} de IA hoje.`}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
