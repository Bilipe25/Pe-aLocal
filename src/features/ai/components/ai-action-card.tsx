'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ArrowRight, Check, Loader2, Undo2, X } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import type { AssistantActionProposal } from '@/domain/ai/assistant-actions';
import { setProductAvailabilityAction } from '@/features/catalog/actions';
import { updateProductPriceAction } from '@/features/catalog/catalog-tools-actions';
import { formatCurrency } from '@/lib/utils';

/** Tempo para desfazer depois de confirmar. */
const UNDO_SECONDS = 10;

const DONE_MESSAGES: Record<AssistantActionProposal['kind'], (name: string) => string> = {
  PAUSE_PRODUCT: (name) => `${name} está pausado.`,
  RESUME_PRODUCT: (name) => `${name} voltou ao cardápio.`,
  CHANGE_PRICE: (name) => `Preço de ${name} atualizado.`,
  CREATE_PROMOTION: (name) => `Promoção de ${name} aberta.`,
};

function availabilityLabel(isAvailable?: boolean, isSoldOut?: boolean) {
  if (isSoldOut) return 'Esgotado';
  return isAvailable === false ? 'Fora do cardápio' : 'À venda';
}

/** Antes → depois, para o dono ver exatamente o que muda. */
function ChangePreview({ action }: { action: AssistantActionProposal }) {
  let before: string | null = null;
  let after: string | null = null;
  if (action.kind === 'CHANGE_PRICE' && action.currentPriceCents !== undefined) {
    before = formatCurrency(action.currentPriceCents);
    after = formatCurrency(action.newPriceCents ?? 0);
  } else if (action.kind === 'PAUSE_PRODUCT') {
    before = availabilityLabel(action.wasAvailable, action.wasSoldOut);
    after = 'Esgotado';
  } else if (action.kind === 'RESUME_PRODUCT') {
    before = availabilityLabel(action.wasAvailable, action.wasSoldOut);
    after = 'À venda';
  }
  if (!before || !after) return null;
  return (
    <p className="flex flex-wrap items-center gap-2 text-sm">
      <span className="text-text-secondary font-medium">{action.productName}</span>
      <span className="text-text-tertiary line-through">{before}</span>
      <ArrowRight className="text-text-tertiary size-3.5" aria-label="para" />
      <span className="text-text-primary font-semibold">{after}</span>
    </p>
  );
}

async function execute(action: AssistantActionProposal) {
  switch (action.kind) {
    case 'PAUSE_PRODUCT':
      return setProductAvailabilityAction(action.productId, { isSoldOut: true });
    case 'RESUME_PRODUCT':
      return setProductAvailabilityAction(action.productId, {
        isSoldOut: false,
        isAvailable: true,
      });
    case 'CHANGE_PRICE':
      return updateProductPriceAction(action.productId, (action.newPriceCents ?? 0) / 100);
    case 'CREATE_PROMOTION':
      return { success: true as const };
  }
}

/** Volta o produto a como estava antes da confirmação. */
async function revert(action: AssistantActionProposal) {
  switch (action.kind) {
    case 'PAUSE_PRODUCT':
    case 'RESUME_PRODUCT':
      return setProductAvailabilityAction(action.productId, {
        isSoldOut: Boolean(action.wasSoldOut),
        isAvailable: action.wasAvailable !== false,
      });
    case 'CHANGE_PRICE':
      return updateProductPriceAction(action.productId, (action.currentPriceCents ?? 0) / 100);
    case 'CREATE_PROMOTION':
      return { success: true as const };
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
  const canUndo = action.kind !== 'CREATE_PROMOTION';

  useEffect(() => {
    if (state !== 'done' || undoLeft <= 0) return;
    const timer = window.setTimeout(() => setUndoLeft((left) => left - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [state, undoLeft]);

  async function confirm() {
    setState('running');
    const result = await execute(action);
    if (!result.success) {
      setState('pending');
      toast.error(result.error.message);
      return;
    }
    setState('done');
    if (canUndo) setUndoLeft(UNDO_SECONDS);
  }

  async function undo() {
    setState('undoing');
    const result = await revert(action);
    if (!result.success) {
      setState('done');
      toast.error(result.error.message);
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
          {DONE_MESSAGES[action.kind](action.productName)}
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
