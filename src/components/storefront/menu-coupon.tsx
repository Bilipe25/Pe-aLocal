'use client';
import { recordBannerTap } from './banner-events';
import { useRef, useState, type CSSProperties } from 'react';
import { Check } from 'lucide-react';
import { toast } from 'sonner';
import { formatCurrency } from '@/lib/utils';
import { useCartStore } from '@/stores/cart-store';
import type { BannerBatch, CouponCard } from '@/domain/banners/menu-batch';
import type { CartFulfillmentOptions } from '@/features/storefront/cart-fulfillment';
import { useCartFulfillment } from '@/hooks/use-cart-fulfillment';
import { useCartQuote } from '@/hooks/use-cart-quote';

export type CouponContext = {
  storeSlug: string;
  scope: string;
  tableCart?: string;
  fulfillment?: CartFulfillmentOptions | null;
  scheduledFor?: string | null;
  verify: () => Promise<BannerBatch | undefined>;
};
type Appearance = {
  card: CouponCard;
  colors: { strong: string; ink: string; soft: string; accent: string };
};
type Control =
  | { saved: true; detail?: string; prompt?: never }
  | {
      saved: false;
      pending: boolean;
      prompt: boolean;
      apply: () => void;
      cancel: () => void;
      detail?: string;
    };

export function CouponFace({ card, colors, control }: { control?: Control } & Appearance) {
  const { accent, soft, strong, ink } = colors;
  const minimum = card.minimum
    ? 'Em pedidos a partir de ' + formatCurrency(card.minimum)
    : 'Sem valor mínimo';
  return (
    <article
      className="mb-card mb-coupon"
      style={
        {
          background: soft,
          color: '#211c18',
          '--coupon-fill': strong,
          '--coupon-ink': ink,
        } as CSSProperties
      }
    >
      <div className="mb-copy">
        <span className="mb-label" style={{ color: accent }}>
          {card.label}
        </span>
        <strong>{card.title}</strong>
        <span className="mb-detail" aria-live="polite">
          {control?.prompt ? 'Trocar o cupom da sacola?' : (control?.detail ?? minimum)}
        </span>
      </div>
      {!control ? (
        <span className="mb-use">Usar</span>
      ) : control.saved ? (
        <span role="status" className="mb-saved">
          <Check size={16} aria-hidden /> Na sacola
        </span>
      ) : (
        <div className="mb-actions">
          <button
            type="button"
            disabled={control.pending}
            onClick={control.apply}
            className="mb-use"
          >
            {control.pending ? 'Verificando…' : control.prompt ? 'Trocar' : 'Usar'}
          </button>
          {control.prompt && (
            <button type="button" disabled={control.pending} onClick={control.cancel}>
              Manter atual
            </button>
          )}
        </div>
      )}
    </article>
  );
}
function SavedCoupon({ card, colors, context }: Appearance & { context: CouponContext }) {
  const items = useCartStore((s) => s.items);
  const revision = useCartStore((s) => s.revision);
  const choice = useCartFulfillment(context.scope, context.fulfillment ?? null);
  const { quote, status } = useCartQuote({
    storeSlug: context.storeSlug,
    items,
    revision,
    couponCode: card.code,
    modality: context.tableCart
      ? 'DINE_IN'
      : (choice?.modality ??
        (context.fulfillment?.pickupEnabled === false ? 'DELIVERY' : 'PICKUP')),
    quoteEndpoint: context.tableCart
      ? '/api/storefront' + context.tableCart.replace(/\/cart$/, '/checkout/quote')
      : undefined,
    scheduledFor: context.scheduledFor,
    deliveryZoneId: choice?.quoteZoneId,
    deliveryPostalCode: choice?.address?.postalCode,
  });
  const issue = quote?.issues.find((i) => i.code === 'COUPON_INVALID');
  const missing = items.length === 0 ? card.minimum : issue?.couponMissing;
  const detail = missing
    ? 'Faltam ' + formatCurrency(missing)
    : (issue?.message ??
      (status === 'error'
        ? 'Confira o desconto na sacola.'
        : items.length && !quote
          ? 'Conferindo o mínimo…'
          : undefined));
  return (
    <CouponFace
      card={card}
      colors={colors}
      control={{
        saved: true,
        detail,
      }}
    />
  );
}

export function LiveCoupon({ card, context, colors }: Appearance & { context: CouponContext }) {
  const code = useCartStore((s) => (s.storeId === context.scope ? s.couponCode : null));
  const [replace, setReplace] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const lock = useRef(false);
  if (code === card.code) return <SavedCoupon card={card} colors={colors} context={context} />;
  async function apply() {
    if (lock.current) return;
    if (code && replace !== code) {
      setReplace(code);
      return;
    }
    lock.current = true;
    setPending(true);
    try {
      const batch = await context.verify();
      const fresh = batch?.cards.find((c) => c.id === card.id);
      if (!batch) {
        toast.error('Não foi possível verificar o cupom. Tente novamente.');
        return;
      }
      if (
        !fresh ||
        fresh.kind !== 'COUPON' ||
        fresh.code !== card.code ||
        fresh.title !== card.title ||
        fresh.minimum !== card.minimum ||
        fresh.label !== card.label
      ) {
        toast.error('Este cupom mudou, venceu ou não está mais disponível.');
        return;
      }
      const cart = useCartStore.getState();
      if (cart.storeId !== context.scope || cart.couponCode !== code) {
        toast.error('A sacola mudou. Confira o cupom e tente novamente.');
        return;
      }
      cart.setCouponCode(fresh.code);
      recordBannerTap(context.storeSlug, context.scope, fresh, !!context.tableCart);
    } catch {
      toast.error('Não foi possível verificar o cupom. Tente novamente.');
    } finally {
      lock.current = false;
      setPending(false);
      setReplace(null);
    }
  }
  return (
    <CouponFace
      card={card}
      colors={colors}
      control={{
        saved: false,
        pending,
        prompt: !!code && replace === code,
        apply,
        cancel: () => setReplace(null),
      }}
    />
  );
}
