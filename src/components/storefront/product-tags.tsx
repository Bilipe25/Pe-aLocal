import {
  PRODUCT_TAG_LABELS,
  servesPeopleLabel,
  type ProductTag,
} from '@/domain/catalog/product-tags';

/** Etiquetas do produto (vegano, picante...) e "serve N pessoas". */
export function ProductTags({
  tags,
  servesPeople,
  className = '',
}: {
  tags?: readonly ProductTag[] | null;
  servesPeople?: number | null;
  className?: string;
}) {
  const serves = servesPeopleLabel(servesPeople);
  if (!tags?.length && !serves) return null;
  return (
    <span className={`storefront-product-tags ${className}`}>
      {serves ? <span className="storefront-product-tag">{serves}</span> : null}
      {tags?.map((tag) => (
        <span key={tag} className="storefront-product-tag">
          {PRODUCT_TAG_LABELS[tag]}
        </span>
      ))}
    </span>
  );
}
