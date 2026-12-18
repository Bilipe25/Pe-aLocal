'use client';
import { useAiScope } from '../scope';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Check, Loader2 } from 'lucide-react';
import { AiMark } from '@/features/ai/components/ai-mark';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import {
  applyProductDescriptionsAction,
  suggestMissingDescriptionsAction,
  type DescriptionSuggestion,
} from '@/features/ai/catalog-actions';

type Draft = DescriptionSuggestion & { selected: boolean };

/**
 * Descrições para os produtos que estão sem: a IA escreve até 8 de uma vez
 * (1 pedido da cota) e o lojista escolhe e ajusta o que salvar.
 */
export function AiBatchDescriptions({ missing }: { missing: number }) {
  const router = useRouter();
  const { storeId } = useAiScope();
  const [drafts, setDrafts] = useState<Draft[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [remainingQuota, setRemainingQuota] = useState<number | null>(null);

  async function generate() {
    setLoading(true);
    const result = await suggestMissingDescriptionsAction(storeId).catch(() => ({
      success: false as const,
      error: { message: 'Falha na conexão. Confira os dados antes de repetir.' },
    }));
    setLoading(false);
    if (!result.success) {
      toast.error(result.error.message);
      return;
    }
    setDrafts(result.data.suggestions.map((item) => ({ ...item, selected: true })));
    setRemainingQuota(result.data.quota.remaining);
  }

  function update(index: number, patch: Partial<Draft>) {
    setDrafts(
      (current) =>
        current?.map((draft, draftIndex) =>
          draftIndex === index ? { ...draft, ...patch } : draft,
        ) ?? null,
    );
  }

  async function save() {
    const chosen = drafts?.filter((draft) => draft.selected && draft.description.trim()) ?? [];
    if (chosen.length === 0) return;
    setSaving(true);
    const result = await applyProductDescriptionsAction(
      chosen.map((draft) => ({ productId: draft.productId, description: draft.description })),
    ).catch(() => ({
      success: false as const,
      error: { message: 'Falha na conexão. Confira os dados antes de repetir.' },
    }));
    setSaving(false);
    if (!result.success) {
      toast.error(result.error.message);
      return;
    }
    const { updated } = result.data;
    toast.success(updated === 1 ? '1 descrição salva.' : `${updated} descrições salvas.`);
    setDrafts(null);
    router.refresh();
  }

  const selectedCount = drafts?.filter((draft) => draft.selected).length ?? 0;

  return (
    <section
      className="border-brand-200 bg-brand-50/60 rounded-xl border p-4"
      aria-labelledby="ai-batch-title"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="ai-batch-title" className="flex items-center gap-2 font-bold">
            <AiMark className="text-brand-600 size-5" aria-hidden="true" />
            Descrições com IA
          </h2>
          <p className="text-text-secondary mt-1 text-sm">
            {missing === 1
              ? '1 produto está sem descrição.'
              : `${missing} produtos estão sem descrição.`}{' '}
            A IA escreve até 8 de uma vez e você escolhe o que salvar.
          </p>
        </div>
        {!drafts ? (
          <Button type="button" size="sm" onClick={generate} disabled={loading}>
            {loading ? (
              <Loader2 className="animate-spin" aria-hidden="true" />
            ) : (
              <AiMark aria-hidden="true" />
            )}
            {loading ? 'Escrevendo…' : 'Escrever descrições'}
          </Button>
        ) : null}
      </div>

      <div aria-live="polite">
        {drafts ? (
          <div className="mt-4 space-y-3">
            <ul className="space-y-3">
              {drafts.map((draft, index) => (
                <li
                  key={draft.productId}
                  className="bg-surface border-border rounded-lg border p-3"
                >
                  <label className="flex items-center gap-2 text-sm font-semibold">
                    <input
                      type="checkbox"
                      checked={draft.selected}
                      onChange={(event) => update(index, { selected: event.target.checked })}
                      className="h-4 w-4"
                    />
                    {draft.name}
                    <span className="text-text-tertiary font-normal">· {draft.category}</span>
                  </label>
                  <textarea
                    value={draft.description}
                    onChange={(event) => update(index, { description: event.target.value })}
                    aria-label={`Descrição de ${draft.name}`}
                    maxLength={500}
                    rows={2}
                    disabled={!draft.selected}
                    className="border-border bg-surface text-text-primary mt-2 w-full rounded-lg border p-2 text-sm disabled:opacity-50"
                  />
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                onClick={save}
                disabled={saving || selectedCount === 0}
              >
                {saving ? (
                  <Loader2 className="animate-spin" aria-hidden="true" />
                ) : (
                  <Check aria-hidden="true" />
                )}
                Salvar {selectedCount} {selectedCount === 1 ? 'descrição' : 'descrições'}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setDrafts(null)}
                disabled={saving}
              >
                Descartar
              </Button>
            </div>
            <p className="text-text-tertiary text-xs">
              A IA pode errar: revise antes de salvar. Só produtos que continuam sem descrição são
              alterados.
              {remainingQuota !== null &&
                ` ${remainingQuota === 1 ? 'Resta 1 pedido' : `Restam ${remainingQuota} pedidos`} de IA hoje.`}
            </p>
          </div>
        ) : null}
      </div>
    </section>
  );
}
