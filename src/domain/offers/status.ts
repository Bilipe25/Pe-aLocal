import { isOfferScheduleActive, type OfferSchedule } from '@/domain/offers/schedule';
import { shiftOfferDate } from '@/domain/offers/editor';
export function isOfferEnded(schedule: OfferSchedule, timeZone: string, now = new Date()) {
  if (!schedule.endsOnExclusive) return false;
  const end =
    schedule.endsOnExclusive instanceof Date
      ? schedule.endsOnExclusive.toISOString().slice(0, 10)
      : schedule.endsOnExclusive.slice(0, 10);
  const local = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  // Overnight windows can continue into the exclusive final date.
  const overnight =
    schedule.startMinute != null &&
    schedule.endMinuteExclusive != null &&
    schedule.endMinuteExclusive < schedule.startMinute;
  if (local < end) return false;
  if (!overnight || local >= shiftOfferDate(end, 1)) return true;
  return !isOfferScheduleActive(schedule, timeZone, now);
}
