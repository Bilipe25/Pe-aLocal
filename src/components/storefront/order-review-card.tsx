'use client';

import { Star } from 'lucide-react';
import { useId, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';

export interface OrderReviewSnapshot {
  rating: number;
  comment: string | null;
}

const LABELS = ['', 'Muito ruim', 'Ruim', 'Regular', 'Bom', 'Excelente'];

function Stars({ value, size = 'h-5 w-5' }: { value: number; size?: string }) {
  return (
    <span className="flex gap-0.5" aria-hidden="true">
      {[1, 2, 3, 4, 5].map((star) => (
        <Star
          key={star}
          className={`${size} ${star <= value ? 'fill-amber-400 text-amber-400' : 'text-tinta/25'}`}
        />
      ))}
    </span>
  );
}

/** Avaliação de 1 a 5 estrelas, mostrada quando o pedido é concluído. */
export function OrderReviewCard({
  publicToken,
  storeSlug,
  storeName,
  initialReview,
}: {
  publicToken: string;
  storeSlug: string;
  storeName?: string;
  initialReview: OrderReviewSnapshot | null;
}) {
  const [review, setReview] = useState(initialReview);
  const [rating, setRating] = useState(0);
  const [hovered, setHovered] = useState(0);
  const [comment, setComment] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const titleId = useId();
  const commentId = useId();

  if (review) {
    return (
      <section
        aria-labelledby={titleId}
        className="border-tinta/10 bg-papel mt-5 rounded-xl border p-4"
      >
        <h3 id={titleId} className="text-tinta text-sm font-semibold">
          Obrigado pela avaliação!
        </h3>
        <div className="mt-2 flex items-center gap-2">
          <Stars value={review.rating} />
          <span className="text-text-muted text-sm">
            {review.rating} de 5 · {LABELS[review.rating]}
          </span>
        </div>
        {review.comment && (
          <p className="text-text-secondary mt-2 text-sm break-words">“{review.comment}”</p>
        )}
      </section>
    );
  }

  async function submit() {
    if (rating < 1 || sending) return;
    setSending(true);
    setError(null);
    try {
      const response = await fetch(
        `/api/orders/track/${encodeURIComponent(publicToken)}/review?storeSlug=${encodeURIComponent(storeSlug)}`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ rating, comment: comment.trim() || undefined }),
        },
      );
      const body = (await response.json().catch(() => null)) as
        | (OrderReviewSnapshot & { error?: { message?: string } })
        | { error?: { message?: string }; message?: string }
        | null;
      if (response.status === 409) {
        setReview({ rating, comment: comment.trim() || null });
        return;
      }
      if (!response.ok || !body || !('rating' in body)) {
        const message =
          (body && 'error' in body && body.error?.message) ||
          (body && 'message' in body && body.message) ||
          'Não foi possível enviar sua avaliação agora.';
        setError(String(message));
        return;
      }
      setReview({ rating: body.rating, comment: body.comment });
    } catch {
      setError('Sem conexão. Tente de novo em instantes.');
    } finally {
      setSending(false);
    }
  }

  const shown = hovered || rating;

  return (
    <section
      aria-labelledby={titleId}
      className="border-tinta/10 bg-papel mt-5 rounded-xl border p-4"
    >
      <h3 id={titleId} className="text-tinta text-sm font-semibold">
        Como foi seu pedido{storeName ? ` na ${storeName}` : ''}?
      </h3>
      <div
        role="radiogroup"
        aria-label="Nota de 1 a 5 estrelas"
        className="mt-2 flex items-center gap-1"
        onMouseLeave={() => setHovered(0)}
      >
        {[1, 2, 3, 4, 5].map((star) => (
          <button
            key={star}
            type="button"
            role="radio"
            aria-checked={rating === star}
            aria-label={`${star} ${star === 1 ? 'estrela' : 'estrelas'} · ${LABELS[star]}`}
            onClick={() => setRating(star)}
            onMouseEnter={() => setHovered(star)}
            className="focus-visible:ring-pimenta flex h-11 w-11 items-center justify-center rounded-lg focus-visible:ring-2 focus-visible:outline-none"
          >
            <Star
              aria-hidden="true"
              className={`h-7 w-7 transition-colors ${
                star <= shown ? 'fill-amber-400 text-amber-400' : 'text-tinta/25'
              }`}
            />
          </button>
        ))}
        <span className="text-text-muted ml-1 text-sm" aria-live="polite">
          {shown ? LABELS[shown] : ''}
        </span>
      </div>
      {rating > 0 && (
        <div className="mt-3 space-y-2">
          <label htmlFor={commentId} className="text-tinta text-sm font-medium">
            Quer contar mais? <span className="text-text-muted font-normal">(opcional)</span>
          </label>
          <Textarea
            id={commentId}
            rows={2}
            maxLength={500}
            value={comment}
            onChange={(event) => setComment(event.target.value)}
            placeholder="O que gostou ou o que podemos melhorar"
          />
          {error && (
            <p className="text-error text-sm" role="alert">
              {error}
            </p>
          )}
          <Button type="button" onClick={() => void submit()} disabled={sending}>
            {sending ? 'Enviando…' : 'Enviar avaliação'}
          </Button>
        </div>
      )}
    </section>
  );
}
