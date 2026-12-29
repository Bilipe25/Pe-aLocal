// As pendências agrupadas da loja, iguais na Visão geral e no sininho.

function plural(count: number, one: string, many: string) {
  return `${count} ${count === 1 ? one : many}`;
}

export function lateOrdersCopy(count: number) {
  return {
    title: plural(count, 'pedido atrasado', 'pedidos atrasados'),
    body: count === 1 ? 'Passou da previsão' : 'Passaram da previsão',
  };
}

export function staleOrdersCopy(count: number) {
  return {
    title: plural(count, 'pedido antigo', 'pedidos antigos'),
    body: count === 1 ? 'Aberto há mais de 24\u00a0h' : 'Abertos há mais de 24\u00a0h',
  };
}

export function pendingReviewsCopy(count: number) {
  return { title: plural(count, 'avaliação', 'avaliações'), body: 'Sem resposta' };
}

/** Até esta nota a avaliação pede resposta, mesmo sem comentário. */
export const LOW_RATING = 3;
export const PENDING_REVIEW_DAYS = 30;

/** Nota baixa ou comentário escrito: é o que vira pendência. */
export function asksForReply(review: { rating: number; comment: string | null }) {
  return review.rating <= LOW_RATING || Boolean(review.comment?.trim());
}
