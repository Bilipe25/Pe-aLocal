import type { CheckoutOfferNoticeDto } from '@/types/storefront';

export function OfferEligibilityNotices({
  notices = [],
  storeSlug,
}: {
  notices?: CheckoutOfferNoticeDto[];
  storeSlug: string;
}) {
  if (!notices.length) return null;
  const needsIdentity = notices.some((notice) => notice.code === 'IDENTITY_REQUIRED');
  return (
    <section
      className="storefront-offer-eligibility"
      aria-label="Condições das ofertas"
      aria-live="polite"
    >
      <h2>Ofertas não aplicadas</h2>
      <ul>
        {notices.map((notice) => (
          <li key={notice.offerId}>
            <strong>{notice.name}</strong>
            <p>{notice.message}</p>
          </li>
        ))}
      </ul>
      <p>
        Você pode continuar com os produtos avulsos pelo valor atualizado. Para continuar sem um
        combo indisponível, remova-o da sacola.
      </p>
      {needsIdentity && (
        <div>
          <a href={`/${encodeURIComponent(storeSlug)}/orders`}>Confirmar acesso em Meus pedidos</a>
          <p>Sua sacola será mantida. Depois de confirmar, volte para revisar os valores.</p>
        </div>
      )}
    </section>
  );
}
