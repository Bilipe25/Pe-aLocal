/** Visto que se desenha sozinho: a mesma marca de "deu certo" na loja e na mesa. */
export function OrderSentCheck() {
  return (
    <svg className="storefront-sent-check" viewBox="0 0 36 36" aria-hidden="true">
      <circle cx="18" cy="18" r="16" />
      <polyline points="11,18.5 16,23.5 25.5,13" />
    </svg>
  );
}
