import { MapPin } from 'lucide-react';

/** Entrega ou retirada que veio da sacola, para o checkout não perguntar de novo. */
export function CheckoutFulfillmentSummary({
  title,
  details,
  mapHref,
  onChange,
}: {
  title: string;
  details: string | null;
  mapHref: string | null;
  /** `null` quando a loja só tem uma opção. */
  onChange: (() => void) | null;
}) {
  return (
    <div className="storefront-checkout-fulfillment">
      <MapPin aria-hidden="true" />
      <div>
        <strong>{title}</strong>
        {details && <span>{details}</span>}
        {mapHref && (
          <a href={mapHref} target="_blank" rel="noopener noreferrer">
            Ver mapa<span className="sr-only"> (abre em outra página)</span>
          </a>
        )}
      </div>
      {onChange && (
        <button type="button" onClick={onChange} aria-label="Trocar entrega ou retirada">
          Trocar
        </button>
      )}
    </div>
  );
}
