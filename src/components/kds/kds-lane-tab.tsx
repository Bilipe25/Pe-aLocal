import type { KeyboardEvent } from 'react';

import { useKdsClockValue } from '@/components/kds/kds-clock';
import { getKdsOrderUrgency } from '@/domain/orders/kds';
import type { KdsLaneDTO } from '@/types/kds';

export function KdsLaneTab({
  lane,
  title,
  selected,
  onSelect,
  onKeyDown,
}: {
  lane: KdsLaneDTO;
  title: string;
  selected: boolean;
  onSelect: () => void;
  onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void;
}) {
  const alertCount = useKdsClockValue(
    (nowMs) => lane.items.filter((order) => getKdsOrderUrgency(order, nowMs) !== 'NORMAL').length,
  );
  const alertLabel =
    lane.key === 'READY' ? 'aguardando' : alertCount === 1 ? 'atrasado' : 'atrasados';
  return (
    <button
      id={`kds-tab-${lane.key}`}
      type="button"
      role="tab"
      aria-selected={selected}
      aria-controls={`kds-lane-${lane.key}`}
      tabIndex={selected ? 0 : -1}
      data-has-alerts={alertCount > 0}
      onClick={onSelect}
      onKeyDown={onKeyDown}
    >
      <span>
        {title} {lane.total}
      </span>
      <small>{alertCount > 0 ? `${alertCount} ${alertLabel}` : 'Sem alertas'}</small>
    </button>
  );
}
