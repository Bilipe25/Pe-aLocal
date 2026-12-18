import { shiftOfferDate } from '@/domain/offers/editor';
import { formatCurrency } from '@/lib/utils';
import type { listOffersForActiveStore } from '@/server/services/offer.service';
import type { CouponData } from '@/features/coupons/components/coupon-form';
interface ScheduleData {
  startsOn: string | null;
  endsOnExclusive: string | null;
  weekdays: string[];
  startMinute: number | null;
  endMinuteExclusive: number | null;
}

const DAY_LABELS: Record<string, string> = {
  MONDAY: 'seg',
  TUESDAY: 'ter',
  WEDNESDAY: 'qua',
  THURSDAY: 'qui',
  FRIDAY: 'sex',
  SATURDAY: 'sáb',
  SUNDAY: 'dom',
};

function formatMinute(minute: number) {
  return `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
}

export function scheduleLabel(schedule: ScheduleData) {
  const parts: string[] = [];
  if (schedule.startsOn || schedule.endsOnExclusive) {
    parts.push(
      `${schedule.startsOn ? new Date(`${schedule.startsOn}T12:00:00Z`).toLocaleDateString('pt-BR') : 'agora'}–${schedule.endsOnExclusive ? new Date(`${shiftOfferDate(schedule.endsOnExclusive, -1)}T12:00:00Z`).toLocaleDateString('pt-BR') : 'sem fim'}`,
    );
  }
  if (schedule.weekdays.length > 0) {
    parts.push(schedule.weekdays.map((day) => DAY_LABELS[day] ?? day).join(', '));
  }
  if (schedule.startMinute != null && schedule.endMinuteExclusive != null) {
    parts.push(
      `${formatMinute(schedule.startMinute)}–${formatMinute(schedule.endMinuteExclusive)}`,
    );
  }
  return parts.join(' · ') || 'Sempre disponível';
}

function formatCouponValue(coupon: CouponData) {
  return coupon.type === 'PERCENTAGE' ? `${coupon.value}%` : formatCurrency(coupon.value);
}

export function couponPromoFacts(coupon: CouponData, timeZone: string) {
  const conditions = [
    coupon.startsAt
      ? 'a partir de ' +
        new Intl.DateTimeFormat('pt-BR', {
          timeZone,
          dateStyle: 'short',
          timeStyle: 'short',
        }).format(new Date(coupon.startsAt))
      : null,
    coupon.minOrderValue ? `pedido mínimo de ${formatCurrency(coupon.minOrderValue)}` : null,
    coupon.type === 'PERCENTAGE' && coupon.maxDiscount
      ? `desconto de até ${formatCurrency(coupon.maxDiscount)}`
      : null,
    coupon.expiresAt
      ? `válido até ${new Intl.DateTimeFormat('pt-BR', { timeZone, dateStyle: 'short', timeStyle: 'short' }).format(new Date(coupon.expiresAt))}`
      : null,
  ].filter(Boolean);
  return {
    kind: 'COUPON' as const,
    title: coupon.code,
    benefit: `${formatCouponValue(coupon)} de desconto`,
    conditions: conditions.length > 0 ? conditions.join(', ') : undefined,
  };
}

export function offerBenefit(
  entry: Awaited<ReturnType<typeof listOffersForActiveStore>>['offers'][number],
) {
  const benefitLabel = entry.offer.quantityPrice
    ? `${entry.offer.quantityPrice.requiredQuantity} itens por ${formatCurrency(entry.offer.quantityPrice.groupFixedPrice)}`
    : entry.offer.bogo
      ? `Compre ${entry.offer.bogo.buyQuantity} e ganhe ${entry.offer.bogo.getQuantity}`
      : entry.offer.cartDiscount
        ? `${formatCurrency(entry.offer.cartDiscount.value)} de desconto${entry.offer.cartDiscount.minSubtotal > 0 ? ` acima de ${formatCurrency(entry.offer.cartDiscount.minSubtotal)}` : ''}`
        : entry.offer.freeDelivery
          ? `Entrega grátis${entry.offer.freeDelivery.minSubtotal > 0 ? ` acima de ${formatCurrency(entry.offer.freeDelivery.minSubtotal)}` : ''}`
          : entry.offer.combo
            ? `${entry.offer.combo.groups.reduce((total, group) => total + group.quantity, 0)} itens por ${formatCurrency(entry.offer.combo.fixedPrice)}`
            : entry.offer.productPrice
              ? `Preço especial de ${formatCurrency(entry.offer.productPrice.fixedPrice)}`
              : 'Benefício automático';
  return benefitLabel;
}
