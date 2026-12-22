import { useKdsClockValue } from '@/components/kds/kds-clock';
import {
  formatKdsElapsed,
  formatKdsElapsedAccessible,
  getKdsElapsedSeconds,
  getKdsOrderUrgency,
  getKdsStageAccessibleLabel,
} from '@/domain/orders/kds';
import type { KdsOrderDTO } from '@/types/kds';

export function KdsStageTimer({ order }: { order: KdsOrderDTO }) {
  const elapsedSeconds = useKdsClockValue((nowMs) => {
    const seconds = getKdsElapsedSeconds(order.stageStartedAt, nowMs);
    // Depois de uma hora o texto só muda por minuto.
    return seconds < 3_600 ? seconds : seconds - (seconds % 60);
  });
  const urgency = useKdsClockValue((nowMs) => getKdsOrderUrgency(order, nowMs));

  return (
    <time
      className="kds-ticket-timer"
      dateTime={`PT${Math.floor(elapsedSeconds / 60)}M${elapsedSeconds % 60}S`}
      aria-label={`${getKdsStageAccessibleLabel(order.status)} ${formatKdsElapsedAccessible(elapsedSeconds)}`}
      data-urgency={urgency.toLowerCase()}
    >
      {formatKdsElapsed(elapsedSeconds)}
    </time>
  );
}
