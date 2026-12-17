'use client';

import Link from 'next/link';
import { useState } from 'react';
import { ArrowRight, Check, Loader2, X } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import type { AssistantActionProposal } from '@/domain/ai/assistant-actions';
import { setProductAvailabilityAction } from '@/features/catalog/actions';
import { updateProductPriceAction } from '@/features/catalog/catalog-tools-actions';

const DONE_MESSAGES: Record<AssistantActionProposal['kind'], (name: string) => string> = {
  PAUSE_PRODUCT: (name) => `Feito: ${name} está pausado.`,
  RESUME_PRODUCT: (name) => `Feito: ${name} voltou ao cardápio.`,
  CHANGE_PRICE: (name) => `Feito: preço de ${name} atualizado.`,
  CREATE_PROMOTION: (name) => `Promoção de ${name} aberta.`,
};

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

/**
 * Cartão de confirmação de uma ação sugerida pela IA. Nada muda na loja até o
 * dono apertar o botão, que chama a mesma ação do painel (com permissão,
 * auditoria e atualização do cardápio).
 */
export function AiActionCard({ action }: { action: AssistantActionProposal }) {
  const [state, setState] = useState<'pending' | 'running' | 'done' | 'dismissed'>('pending');

  async function confirm() {
    setState('running');
    const result = await execute(action);
    if (!result.success) {
      setState('pending');
      toast.error(result.error.message);
      return;
    }
    setState('done');
    toast.success(DONE_MESSAGES[action.kind](action.productName));
  }

  if (state === 'dismissed') {
    return <p className="text-text-tertiary text-xs">Ação descartada. Nada foi alterado.</p>;
  }
  if (state === 'done') {
    return (
      <p className="text-success flex items-center gap-1.5 text-sm font-medium">
        <Check className="size-4" aria-hidden="true" />
        {DONE_MESSAGES[action.kind](action.productName)}
      </p>
    );
  }

  return (
    <div className="border-brand-200 bg-brand-50 max-w-[85%] space-y-2 rounded-xl border p-3">
      <p className="text-text-primary text-sm">{action.summary}</p>
      <div className="flex flex-wrap gap-2">
        {action.href ? (
          <Button asChild size="sm" onClick={() => setState('done')}>
            <Link href={action.href}>
              {action.confirmLabel} <ArrowRight aria-hidden="true" />
            </Link>
          </Button>
        ) : (
          <Button type="button" size="sm" onClick={confirm} disabled={state === 'running'}>
            {state === 'running' ? (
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
          disabled={state === 'running'}
        >
          <X aria-hidden="true" /> Agora não
        </Button>
      </div>
      <p className="text-text-tertiary text-xs">Nada muda até você confirmar.</p>
    </div>
  );
}
