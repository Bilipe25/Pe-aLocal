export const PRODUCT_TAGS = [
  'VEGAN',
  'VEGETARIAN',
  'GLUTEN_FREE',
  'LACTOSE_FREE',
  'SPICY',
] as const;

export type ProductTag = (typeof PRODUCT_TAGS)[number];

export const PRODUCT_TAG_LABELS: Record<ProductTag, string> = {
  VEGAN: 'Vegano',
  VEGETARIAN: 'Vegetariano',
  GLUTEN_FREE: 'Sem glúten',
  LACTOSE_FREE: 'Sem lactose',
  SPICY: 'Picante',
};

export function servesPeopleLabel(servesPeople: number | null | undefined): string | null {
  if (!servesPeople) return null;
  return servesPeople === 1 ? 'Serve 1 pessoa' : `Serve ${servesPeople} pessoas`;
}
