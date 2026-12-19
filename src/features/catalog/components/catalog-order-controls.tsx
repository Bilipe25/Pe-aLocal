'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowDown, ArrowUp, LoaderCircle } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import {
  moveCategoryAction,
  moveOptionAction,
  moveOptionGroupAction,
  moveProductAction,
} from '@/features/catalog/actions';

type OrderedItem = 'category' | 'product' | 'optionGroup' | 'option';

const moveActions = {
  category: moveCategoryAction,
  product: moveProductAction,
  optionGroup: moveOptionGroupAction,
  option: moveOptionAction,
};

export function CatalogOrderControls({
  id,
  kind,
  label,
  canMoveUp,
  canMoveDown,
  bordered = false,
}: {
  id: string;
  kind: OrderedItem;
  label: string;
  canMoveUp: boolean;
  canMoveDown: boolean;
  /** Setas com borda, como no modo "Organizar". */
  bordered?: boolean;
}) {
  const router = useRouter();
  const [moving, setMoving] = useState<'up' | 'down' | null>(null);

  async function move(direction: 'up' | 'down') {
    setMoving(direction);
    try {
      const result = await moveActions[kind](id, direction);
      if (!result.success) {
        toast.error(result.error.message);
        return;
      }
      router.refresh();
    } finally {
      setMoving(null);
    }
  }

  return (
    <div className={bordered ? 'flex items-center gap-1.5' : 'flex items-center gap-1'} role="group" aria-label={`Ordenar ${label}`}>
      <Button
        type="button"
        variant={bordered ? 'outline' : 'ghost'}
        size="icon"
        className={bordered ? 'bg-surface size-11 disabled:opacity-45' : undefined}
        disabled={!canMoveUp || moving !== null}
        aria-label={`Mover ${label} para cima`}
        aria-busy={moving === 'up'}
        onClick={() => move('up')}
      >
        {moving === 'up' ? (
          <LoaderCircle className="animate-spin" aria-hidden="true" />
        ) : (
          <ArrowUp aria-hidden="true" />
        )}
      </Button>
      <Button
        type="button"
        variant={bordered ? 'outline' : 'ghost'}
        size="icon"
        className={bordered ? 'bg-surface size-11 disabled:opacity-45' : undefined}
        disabled={!canMoveDown || moving !== null}
        aria-label={`Mover ${label} para baixo`}
        aria-busy={moving === 'down'}
        onClick={() => move('down')}
      >
        {moving === 'down' ? (
          <LoaderCircle className="animate-spin" aria-hidden="true" />
        ) : (
          <ArrowDown aria-hidden="true" />
        )}
      </Button>
    </div>
  );
}
