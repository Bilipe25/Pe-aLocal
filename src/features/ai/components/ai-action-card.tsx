'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ArrowRight, Check, Loader2, Undo2, X } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import type { AssistantActionProposal } from '@/domain/ai/assistant-actions';
import { setProductAvailabilityAction } from '@/features/catalog/actions';
import {
  setAiCategoryVisibilityAction,
  updateProductPriceAction,
} from '@/features/catalog/catalog-tools-actions';
import { notifyStoreMemoryChange } from '@/features/ai/assistant-events';
import { addStoreMemoryAction, removeStoreMemoryAction } from '@/features/ai/memory-actions';
import { toggleStoreStatusAction, updateEstimatedTimeAction } from '@/features/stores/actions';

/** Tempo para desfazer depois de confirmar. */
const UNDO_SECONDS = 10;

const DONE_MESSAGES: Record<AssistantActionProposal['kind'], (name: string) => string> = {
  PAUSE_PRODUCT: (name) => `${name} está pausado.`,
  RESUME_PRODUCT: (name) => `${name} voltou ao cardápio.`,
  CHANGE_PRICE: (name) => `Preço de ${name} atualizado.`,
  CREATE_PROMOTION: (name) => `Promoção de ${name} aberta.`,
  PAUSE_CATEGORY: (name) => `${name} saiu do cardápio.`,
  RESUME_CATEGORY: (name) => `${name} voltou ao cardápio.`,
  STORE_STATUS: () => 'Status da loja atualizado.',
  DELIVERY_TIME: () => 'Tempo de entrega atualizado.',
  CREATE_COUPON: (name) => `Cupom ${name} aberto.`,
  REMEMBER: () => 'Guardado na memória da loja.',
};

/** Antes → depois, para o dono ver exatamente o que muda. */
function ChangePreview({ action }: { action: AssistantActionProposal }) {
  if (!action.before || !action.after) return null;
  return (
    <p className="flex flex-wrap items-center gap-2 text-sm">
      <span className="text-text-secondary font-medium">{action.targetName}</span>
      <span className="text-text-tertiary line-through">{action.before}</span>
      <ArrowRight className="text-text-tertiary size-3.5" aria-label="para" />
      <span className="text-text-primary font-semibold">{action.after}</span>
    </p>
  );
}

type Outcome =
  | { success: true; configurationVersion?: number; createdId?: string }
  | { success: false; message: string };

/** As ações do painel devolvem formatos um pouco diferentes; aqui vira um só. */
function outcome(result: {
  success: boolean;
  error?: { message: string };
  configurationVersion?: number;
}): Outcome {
  return result.success
    ? { success: true, configurationVersion: result.configurationVersion }
    : { success: false, message: result.error?.message ?? 'Não foi possível concluir.' };
}

async function execute(action: AssistantActionProposal): Promise<Outcome> {
  switch (action.kind) {
    case 'PAUSE_PRODUCT':
      return outcome(
        await setProductAvailabilityAction(action.targetId, { isSoldOut: true }, action.version),
      );
    case 'RESUME_PRODUCT':
      return outcome(
        await setProductAvailabilityAction(
          action.targetId,
          {
            isSoldOut: false,
            isAvailable: true,
          },
          action.version,
        ),
      );
    case 'CHANGE_PRICE':
      return outcome(
        await updateProductPriceAction(
          action.targetId,
          (action.newPriceCents ?? 0) / 100,
          action.version,
        ),
      );
    case 'PAUSE_CATEGORY':
    case 'RESUME_CATEGORY':
      return outcome(
        await setAiCategoryVisibilityAction(
          action.targetId,
          action.kind === 'RESUME_CATEGORY',
          action.version!,
        ),
      );
    case 'STORE_STATUS':
      return outcome(
        await toggleStoreStatusAction(
          action.targetId,
          action.configurationVersion ?? 0,
          action.newStatus ?? 'CLOSED',
        ),
      );
    case 'DELIVERY_TIME':
      return outcome(
        await updateEstimatedTimeAction(
          action.targetId,
          action.configurationVersion ?? 0,
          action.newMinutes ?? { min: 30, max: 50 },
        ),
      );
    case 'REMEMBER': {
      const result = await addStoreMemoryAction(action.memoryText ?? '', action.targetId);
      if (!result.success) return { success: false, message: result.error.message };
      notifyStoreMemoryChange({ type: 'added', item: result.data });
      return { success: true, createdId: result.data.id };
    }
    case 'CREATE_PROMOTION':
    case 'CREATE_COUPON':
      return { success: true };
  }
}

/** Volta a como estava antes da confirmação. */
async function revert(
  action: AssistantActionProposal,
  configurationVersion: number | undefined,
  createdId: string | undefined,
): Promise<Outcome> {
  switch (action.kind) {
    case 'REMEMBER': {
      if (!createdId) return { success: true };
      const result = outcome(await removeStoreMemoryAction(createdId, action.targetId));
      if (result.success) notifyStoreMemoryChange({ type: 'removed', id: createdId });
      return result;
    }
    case 'PAUSE_PRODUCT':
    case 'RESUME_PRODUCT':
      return outcome(
        await setProductAvailabilityAction(
          action.targetId,
          {
            isSoldOut: Boolean(action.wasSoldOut),
            isAvailable: action.wasAvailable !== false,
          },
          action.version! + 1,
        ),
      );
    case 'CHANGE_PRICE':
      return outcome(
        await updateProductPriceAction(
          action.targetId,
          (action.currentPriceCents ?? 0) / 100,
          action.version! + 1,
        ),
      );
    case 'STORE_STATUS':
      return outcome(
        await toggleStoreStatusAction(
          action.targetId,
          configurationVersion ?? 0,
          action.previousStatus ?? 'CLOSED',
        ),
      );
    case 'DELIVERY_TIME':
      return outcome(
        await updateEstimatedTimeAction(
          action.targetId,
          configurationVersion ?? 0,
          action.previousMinutes ?? { min: 30, max: 50 },
        ),
      );
    default:
      return { success: true };
  }
}

type CardState = 'pending' | 'running' | 'done' | 'undoing' | 'undone' | 'dismissed';

/**
 * Cartão de confirmação de uma ação sugerida pela IA. Nada muda na loja até o
 * dono apertar o botão, que chama a mesma ação do painel (com permissão,
 * auditoria e atualização do cardápio). Depois, dá para desfazer por 10 s.
 */
export function AiActionCard({ action }: { action: AssistantActionProposal }) {
  const [state, setState] = useState<CardState>('pending');
  const [undoLeft, setUndoLeft] = useState(0);
  const canUndo = action.undoable;
  // Loja: a versão muda ao confirmar; o desfazer usa a nova.
  const [version, setVersion] = useState<number | undefined>();
  const [createdId, setCreatedId] = useState<string | undefined>();

  useEffect(() => {
    if (state !== 'done' || undoLeft <= 0) return;
    const timer = window.setTimeout(() => setUndoLeft((left) => left - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [state, undoLeft]);

  async function confirm() {
    setState('running');
    const result = await execute(action).catch(() => ({
      success: false as const,
      message: 'Confira a loja antes de tentar novamente.',
    }));
    if (!result.success) {
      setState('pending');
      toast.error(result.message);
      return;
    }
    setVersion(result.configurationVersion);
    setCreatedId(result.createdId);
    setState('done');
    if (canUndo) setUndoLeft(UNDO_SECONDS);
  }

  async function undo() {
    setState('undoing');
    const result = await revert(action, version, createdId).catch(() => ({
      success: false as const,
      message: 'Confira a loja antes de tentar novamente.',
    }));
    if (!result.success) {
      setState('done');
      toast.error(result.message);
      return;
    }
    setUndoLeft(0);
    setState('undone');
  }

  if (state === 'dismissed' || state === 'undone') {
    return (
      <p className="text-text-tertiary text-xs">
        {state === 'undone'
          ? 'Desfeito: voltou como estava.'
          : 'Ação descartada. Nada foi alterado.'}
      </p>
    );
  }

  if (state === 'done' || state === 'undoing') {
    return (
      <div
        className="border-success/30 bg-success-light flex max-w-[92%] flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border px-3 py-2"
        role="status"
      >
        <p className="text-success flex items-center gap-1.5 text-sm font-semibold">
          <Check className="size-4" aria-hidden="true" />
          {DONE_MESSAGES[action.kind](action.targetName)}
        </p>
        {canUndo && undoLeft > 0 && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={undo}
            disabled={state === 'undoing'}
            className="text-text-secondary -my-1 h-8"
          >
            {state === 'undoing' ? (
              <Loader2 className="animate-spin" aria-hidden="true" />
            ) : (
              <Undo2 aria-hidden="true" />
            )}
            Desfazer ({undoLeft})
          </Button>
        )}
      </div>
    );
  }

  const running = state === 'running';
  return (
    <div className="border-brand-200 bg-brand-50 w-full max-w-[92%] space-y-2.5 rounded-xl border p-3">
      <p className="text-text-primary text-sm">{action.summary}</p>
      <ChangePreview action={action} />
      <div className="flex flex-wrap gap-2">
        {action.href ? (
          <Button asChild size="sm" onClick={() => setState('done')}>
            <Link href={action.href}>
              {action.confirmLabel} <ArrowRight aria-hidden="true" />
            </Link>
          </Button>
        ) : (
          <Button type="button" size="sm" onClick={confirm} disabled={running}>
            {running ? (
              <Loader2 className="animate-spin" aria-hidden="true" />
            ) : (
              <Check aria-hidden="true" />
            )}
            {action.confirmLabel}
          </Button>
        )}
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => setState('dismissed')}
          disabled={running}
        >
          <X aria-hidden="true" /> Agora não
        </Button>
      </div>
      <p className="text-text-tertiary text-xs">Nada muda até você confirmar.</p>
    </div>
  );
}
